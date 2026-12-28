import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import {
  buildHolidayMap,
  getHolidayData,
  scheduleBackgroundMaintenance,
} from '../src/utils/holidays';
import { toSqliteDateTime } from '../src/utils/time';

const CP932_OFFICIAL_HEADER = new Uint8Array([
  141, 145, 150, 175, 130, 204, 143, 106, 147, 250, 129, 69, 139, 120, 147, 250,
  140, 142, 147, 250, 44, 141, 145, 150, 175, 130, 204, 143, 106, 147, 250, 129,
  69, 139, 120, 147, 250, 150, 188, 143, 204, 13, 10,
]);

function buildOfficialCp932Csv(years: readonly number[]): Uint8Array {
  const rows: string[] = [];
  for (const year of years) {
    for (let day = 1; day <= 16; day += 1) {
      rows.push(`${year}/1/${day},Holiday-${year}-${day}\r\n`);
    }
  }
  const body = new TextEncoder().encode(rows.join(''));
  const combined = new Uint8Array(CP932_OFFICIAL_HEADER.length + body.length);
  combined.set(CP932_OFFICIAL_HEADER, 0);
  combined.set(body, CP932_OFFICIAL_HEADER.length);
  return combined;
}

async function seedOfficialCache(year: number, syncedAt: string): Promise<void> {
  const holidays = Array.from({ length: 16 }, (_, index) => ({
    date_str: `${year}-01-${String(index + 1).padStart(2, '0')}`,
    name_ja: `テスト祝日${index + 1}`,
  }));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM holidays_cache WHERE year = ?').bind(year),
    ...holidays.map((holiday) => env.DB.prepare(
      'INSERT INTO holidays_cache (year, date_str, name_ja, source) VALUES (?, ?, ?, ?)',
    ).bind(year, holiday.date_str, holiday.name_ja, 'official-csv')),
    env.DB.prepare(
      `INSERT INTO holiday_sync_state (year, source, item_count, source_modified, synced_at)
       VALUES (?, 'official-csv', ?, NULL, ?)
       ON CONFLICT(year) DO UPDATE SET
         item_count = excluded.item_count,
         synced_at = excluded.synced_at`,
    ).bind(year, holidays.length, syncedAt),
  ]);
}

describe('official Japanese holiday fallback', () => {
  it('contains the Cabinet Office 2026 substitute and statutory holidays', async () => {
    const data = await getHolidayData(env, 2026);
    const map = buildHolidayMap(data.holidays);
    expect(data).toMatchObject({ source: 'rule-based', complete: false });
    expect(data.holidays).toHaveLength(18);
    expect(map.get('2026-05-06')).toBe('休日'); // Substitute holiday for Children's Day
    expect(map.get('2026-09-22')).toBe('休日'); // Substitute holiday for Autumnal Equinox
  });

  it('correctly calculates Silver Week citizens holidays in 2032', async () => {
    // 2032 has a Citizen's Holiday (国民の休日) on 9/21
    // 9/20 is Respect for the Aged Day
    // 9/22 is Autumnal Equinox
    const data = await getHolidayData(env, 2032);
    const map = buildHolidayMap(data.holidays);
    expect(data).toMatchObject({ source: 'rule-based', complete: false });
    expect(map.get('2032-09-20')).toBe('敬老の日');
    expect(map.get('2032-09-21')).toBe('休日');
    expect(map.get('2032-09-22')).toBe('秋分の日');
  });

  it('correctly creates substitute holidays when holiday falls on Sunday', async () => {
    // 2034-01-01 should be a Sunday. So 2034-01-02 should be a substitute holiday.
    const data = await getHolidayData(env, 2034);
    const map = buildHolidayMap(data.holidays);
    expect(map.get('2034-01-01')).toBe('元日');
    expect(map.get('2034-01-02')).toBe('休日');
  });

  it('does not pretend an unpublished future year is a working calendar if < 2016', async () => {
    const data = await getHolidayData(env, 2015);
    expect(data).toMatchObject({ source: 'unavailable', complete: false, holidays: [] });
  });

  it('refuses to derive years whose calendar the standing rules cannot reproduce', async () => {
    // 2019 had no Emperor's Birthday and gained four imperial succession days;
    // 2020 and 2021 moved Marine Day, Mountain Day and Sports Day for the
    // Olympics. Deriving them would produce a confidently wrong calendar, so
    // they must fall through to the official CSV instead.
    for (const year of [2016, 2019, 2020, 2021]) {
      const data = await getHolidayData(env, year);
      expect(data).toMatchObject({ year, source: 'unavailable', complete: false, holidays: [] });
    }

    // The equinox approximations are only published through 2099.
    expect(await getHolidayData(env, 2100)).toMatchObject({ source: 'unavailable' });
  });

  it('keeps a finished year authoritative no matter how old its cache is', async () => {
    const now = new Date('2026-08-25T00:00:00Z');

    // The weekly job only refreshes the current and next year, so a past year's
    // cache is always months old. It must not be reported as incomplete.
    await seedOfficialCache(2019, '2026-01-05 03:00:00');
    expect(await getHolidayData(env, 2019, now)).toMatchObject({
      source: 'cache',
      complete: true,
    });

    // The current year does still have to be refreshed.
    await seedOfficialCache(2026, '2026-01-05 03:00:00');
    expect(await getHolidayData(env, 2026, now)).toMatchObject({
      source: 'cache',
      complete: false,
    });

    await seedOfficialCache(2026, '2026-08-24 03:00:00');
    expect(await getHolidayData(env, 2026, now)).toMatchObject({
      source: 'cache',
      complete: true,
    });
  });

  it('derives the first year the standing rules fully cover', async () => {
    const data = await getHolidayData(env, 2022);
    const map = buildHolidayMap(data.holidays);
    expect(data).toMatchObject({ source: 'rule-based', complete: false });
    expect(map.get('2022-07-18')).toBe('海の日'); // 3rd Monday, back to the standing rule
    expect(map.get('2022-08-11')).toBe('山の日');
    expect(map.get('2022-10-10')).toBe('スポーツの日'); // 2nd Monday
    expect(map.get('2022-02-23')).toBe('天皇誕生日');
  });

  it('lazily refreshes stale holiday caches, purges expired sessions, and backs off on failure', async () => {
    const lazyEnv = {
      ...env,
      LAZY_MAINTENANCE_ENABLED: 'true',
    } as CloudflareBindings;
    const now = new Date();
    const threeDaysAgo = toSqliteDateTime(new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000));
    const eightDaysAgo = toSqliteDateTime(new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000));
    const currentJstYear = new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCFullYear();
    const nextJstYear = currentJstYear + 1;

    await env.DB.prepare(
      `INSERT INTO users (username, password_hash, display_name, is_admin)
       VALUES ('admin', 'pbkdf2$1$aa$bb', 'Admin', 1)`,
    ).run();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO sessions (token_id, user_id, expires_at, auth_version)
         VALUES ('expired-token', 1, '2020-01-01 00:00:00', 1)`,
      ),
      env.DB.prepare(
        `INSERT INTO sessions (token_id, user_id, expires_at, auth_version)
         VALUES ('active-token', 1, '2099-01-01 00:00:00', 1)`,
      ),
    ]);

    // Fresh cache (< 7 days): skips background work with zero outbound fetch.
    await seedOfficialCache(currentJstYear, threeDaysAgo);
    const freshObserved = await getHolidayData(env, currentJstYear, now);
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      },
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => (
      new Response(buildOfficialCp932Csv([currentJstYear, nextJstYear]), { status: 200 })
    ));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      scheduleBackgroundMaintenance(lazyEnv, ctx, {
        observedHolidayData: freshObserved,
        now,
      });
      expect(pending).toHaveLength(0);
      expect(fetchSpy).not.toHaveBeenCalled();

      // Stale cache (>= 7 days): coalesces concurrent triggers into one refresh + session purge.
      await seedOfficialCache(currentJstYear, eightDaysAgo);
      const staleObserved = await getHolidayData(env, currentJstYear, now);
      scheduleBackgroundMaintenance(lazyEnv, ctx, {
        observedHolidayData: staleObserved,
        now,
      });
      scheduleBackgroundMaintenance(lazyEnv, ctx, {
        observedHolidayData: staleObserved,
        now,
      });
      expect(pending).toHaveLength(2);
      await Promise.all(pending);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const remainingSessions = await env.DB.prepare(
        'SELECT token_id FROM sessions ORDER BY token_id',
      ).all<{ token_id: string }>();
      expect(remainingSessions.results.map((row) => row.token_id)).toEqual(['active-token']);
      expect(await getHolidayData(env, nextJstYear, new Date())).toMatchObject({
        source: 'cache',
        complete: true,
      });

      // Failure backoff: records a 15-minute cooldown in holiday_sync_failures.
      pending.length = 0;
      await env.DB.prepare('DELETE FROM holiday_sync_state WHERE year = ?').bind(currentJstYear).run();
      fetchSpy.mockResolvedValue(new Response('upstream error', { status: 503 }));

      scheduleBackgroundMaintenance(lazyEnv, ctx, { now: new Date() });
      await Promise.all(pending);
      expect(fetchSpy).toHaveBeenCalledTimes(2);

      pending.length = 0;
      scheduleBackgroundMaintenance(lazyEnv, ctx, { now: new Date() });
      await Promise.all(pending);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      fetchSpy.mockRestore();
      consoleSpy.mockRestore();
    }
  });
});
