"""Original synthesized score for the EdgeKintai intro film. D major, 96 BPM.

Additive synthesis and filtered noise only, no samples. The film is cut on the
same grid (a beat is 0.625 s, a bar 2.5 s); cue times mirror CUE in film.html.

Run: uv run --with numpy python source/score.py <out.wav>
"""
import sys
import wave

import numpy as np

SR, DUR = 48000, 39.2
N = int(SR * DUR)
BEAT = 0.625
BAR = 4 * BEAT
CUE = dict(clockIn=5.0, lapseA=7.5, lapseB=8.75, clockOut=9.375, navCal=10.625, wave=10.8, navSum=15.0, scrollA=17.5,
           excel=19.375, sheet=19.55, a4=21.25, phones=25.0, flip=26.25, admin=28.75, mark=30.0, deploy=32.5,
           steps=33.4375, step=0.3125, board=35.3, end=36.25)
rng = np.random.default_rng(20261117)
L, R = np.zeros(N), np.zeros(N)       # dry bus
SL, SR_ = np.zeros(N), np.zeros(N)    # reverb send


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def add(buf, start, sig, gain=1.0):
    i = int(round(start * SR))
    if i >= N or i + len(sig) <= 0:
        return
    if i < 0:
        sig, i = sig[-i:], 0
    n = min(len(sig), N - i)
    buf[i:i + n] += sig[:n] * gain


def place(start, sig, gain=1.0, pan=0.5, send=0.5):
    """Equal-power pan onto the dry bus, with a share sent to the reverb."""
    gl, gr = np.cos(pan * np.pi / 2), np.sin(pan * np.pi / 2)
    add(L, start, sig, gain * gl)
    add(R, start, sig, gain * gr)
    add(SL, start, sig, gain * send * (0.4 + 0.6 * gl))
    add(SR_, start, sig, gain * send * (0.4 + 0.6 * gr))


def env(n, a, r):
    e = np.ones(n)
    na, nr = min(n, int(a * SR)), min(n, int(r * SR))
    e[:na] = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, na))
    e[n - nr:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, nr))
    return e


def lowpass(x, fc, order=2):
    spec = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(spec / np.sqrt(1 + (f / fc) ** (2 * order)), len(x))


def highpass(x, fc, order=2):
    return x - lowpass(x, fc, order)


def piano(midi, vel=0.7, dur=3.2, bright=0.0):
    """Felt-piano tone: stretched partials, faster decay up high, a soft hammer."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    stretch = 0.00035 * (1 + (midi - 48) / 40)
    sig = np.zeros(n)
    for k in range(1, 15):
        fk = f * k * np.sqrt(1 + stretch * k * k)
        if fk > 9000:
            break
        amp = k ** -(1.35 - 0.3 * bright) * np.exp(-0.42 * (k - 1) * (1.05 - vel))
        decay = (0.75 + 0.36 * k) * (f / 220) ** 0.45
        for det, ph in ((1.0, 0.0), (1.0009, 1.7)):
            sig += 0.5 * amp * np.sin(2 * np.pi * fk * det * t + ph + 0.3 * k) * (0.7 * np.exp(-decay * t) + 0.3 * np.exp(-decay * 0.28 * t))
    hammer = lowpass(rng.standard_normal(n), 1400 + 2600 * vel + 2500 * bright) * np.exp(-t * 85) * (0.5 + 0.5 * bright)
    sig = (sig + hammer) * (1 - np.exp(-t * (500 + 900 * vel))) * env(n, 0.001, 0.35)
    return sig * vel


def bell(midi, decay=4.5, dur=2.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    return np.sin(2 * np.pi * f * t + 0.8 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-9 * t)) * np.exp(-decay * t) * (1 - np.exp(-t * 700))


def tick(f0=2100, length=0.022):
    n = int(length * SR)
    t = np.arange(n) / SR
    return np.sin(2 * np.pi * (f0 + 400 * rng.random()) * t) * np.exp(-t * 300)


# ---- harmony: one chord per half bar ---------------------------------------
D, Asus, Dmaj9, Bm9, Gmaj9, A69, DF, Em9, A7s, Fsm7, Bm7, Dfin = (
    (38, [50, 57, 64, 66, 69]), (45, [57, 59, 62, 64, 66]), (38, [54, 57, 61, 64, 66]), (35, [54, 57, 61, 62, 66]),
    (43, [54, 57, 59, 62, 66]), (45, [52, 57, 59, 61, 66]), (42, [57, 61, 62, 64, 69]), (40, [55, 59, 62, 66, 67]),
    (45, [55, 57, 62, 64, 67]), (42, [57, 61, 64, 66, 69]), (47, [57, 59, 62, 66, 69]), (38, [50, 57, 62, 66, 69]),
)
HALF = [D, D, D, Asus, Dmaj9, Dmaj9, Bm9, Bm9, Gmaj9, Gmaj9, A69, A69, DF, DF, Em9, A7s,
        Bm9, Bm9, Gmaj9, Gmaj9, Dmaj9, Dmaj9, Fsm7, Bm7, Gmaj9, Gmaj9, Em9, A7s, Asus, Asus, Dfin, Dfin]
GROOVE_A, GROOVE_B = CUE['clockIn'], 35.0     # rhythm section plays between the first punch and the pull-back

# pad: detuned sines, slow swell per chord, crossfading into the next
i = 0
while i < len(HALF):
    j = i
    while j + 1 < len(HALF) and HALF[j + 1] is HALF[i]:
        j += 1
    a, b = i * BAR / 2 - 0.5, (j + 1) * BAR / 2 + 1.3
    n = int((b - a) * SR)
    t = np.arange(n) / SR
    e = env(n, 1.1 if i else 0.3, 1.9 if j + 1 < len(HALF) else 3.5)
    level = 0.78 if a < GROOVE_A - 1 else (0.8 if a < 19 else 1.0)
    for k, m in enumerate(HALF[i][1]):
        f = hz(m)
        for side, bus, send in ((-1, L, SL), (1, R, SR_)):
            det = 1 + side * 0.0017 * (1 + k % 3)
            trem = 1 + 0.1 * np.sin(2 * np.pi * (0.13 + 0.028 * k) * t + k + side)
            v = np.sin(2 * np.pi * f * det * t) + 0.36 * np.sin(2 * np.pi * 2 * f * det * t + 0.4) + 0.12 * np.sin(2 * np.pi * 3 * f * t)
            sig = v * e * trem * 0.0185 * level * (0.72 if m < 56 else 1)
            add(bus, a, sig)
            add(send, a, sig, 0.8)
    i = j + 1

# bass: root on one, a lighter push before three
for h, (root, _) in enumerate(HALF):
    ts = h * BAR / 2
    if not GROOVE_A <= ts < GROOVE_B + 2.4:
        continue
    for off, length, g in ((0.0, 1.05, 1.0), (0.9375, 0.3, 0.55)):
        n = int(length * SR)
        t = np.arange(n) / SR
        f = hz(root if root > 39 else root + 12)
        sig = np.tanh(1.4 * (np.sin(2 * np.pi * f * t) + 0.45 * np.sin(2 * np.pi * 2 * f * t))) * env(n, 0.012, 0.22) * np.exp(-1.2 * t)
        add(L, ts + off, sig, 0.07 * g)
        add(R, ts + off, sig, 0.07 * g)

# left hand: broken chord in eighths, soft
EIGHTH = BEAT / 2
for e8 in range(int(DUR / EIGHTH)):
    ts = e8 * EIGHTH
    if not GROOVE_A <= ts < GROOVE_B:
        continue
    notes = HALF[int(ts / (BAR / 2))][1]
    m = notes[[0, 2, 1, 3, 0, 2, 4, 3][e8 % 8]]
    vel = 0.34 + 0.08 * (e8 % 4 == 0) + 0.05 * rng.random()
    place(ts + rng.random() * 0.006, piano(m, vel, 1.6, 0.5), 0.085, 0.36 + 0.12 * np.sin(e8 * 1.3), 0.45)

# right hand: the tune, eight slots per bar (0 = rest)
TUNE = [
    [74, 0, 0, 0, 69, 0, 0, 0], [71, 0, 0, 69, 0, 0, 66, 0],
    [78, 0, 76, 74, 0, 69, 0, 74], [76, 0, 74, 71, 0, 66, 0, 69], [74, 0, 71, 69, 0, 67, 0, 71], [73, 0, 76, 0, 69, 0, 73, 76],
    [78, 0, 81, 78, 0, 74, 0, 76], [79, 0, 76, 74, 73, 0, 76, 0], [78, 0, 74, 71, 0, 74, 0, 78], [79, 0, 78, 74, 0, 71, 0, 74],
    [81, 0, 78, 74, 0, 78, 0, 81], [76, 0, 73, 69, 74, 0, 71, 0], [74, 0, 71, 79, 0, 78, 0, 74], [76, 0, 79, 76, 73, 0, 76, 81],
    [81, 0, 0, 78, 0, 76, 0, 0], [74, 0, 0, 0, 0, 0, 0, 0],
]
for bar, slots in enumerate(TUNE):
    for k, m in enumerate(slots):
        if not m:
            continue
        ts = bar * BAR + k * EIGHTH + (0.012 if k % 2 else 0)
        vel = (0.58 if bar < 2 else 0.64) + 0.1 * (k == 0) + 0.06 * rng.random()
        place(ts, piano(m, vel, 3.0, 1.0), 0.17, 0.56 + 0.1 * np.sin(bar + k), 0.62)
        if bar >= 6 and k == 0:
            place(ts, piano(m - 12, vel * 0.7, 2.6), 0.07, 0.48, 0.6)   # octave below on the downbeat once it opens up

# final chord, rolled
for k, m in enumerate([38, 50, 57, 62, 66, 69, 74, 78]):
    place(37.5 + k * 0.045, piano(m, 0.6, 4.2), 0.12 if m > 45 else 0.16, 0.3 + 0.05 * k, 0.75)

# drums: felt kick on one and three, brushed backbeat, light eighths
for b in range(int(DUR / BEAT)):
    ts = b * BEAT
    if not GROOVE_A <= ts < GROOVE_B:
        continue
    drive = 0.75 if ts < 10 else 1.0
    if b % 2 == 0:
        n = int(0.4 * SR)
        t = np.arange(n) / SR
        kick = np.sin(2 * np.pi * (48 * t + 34 * (1 - np.exp(-t * 28)) / 28 * 1.5)) * np.exp(-9.5 * t) * (1 - np.exp(-t * 600))
        add(L, ts, kick, 0.115 * drive * (1.0 if b % 4 == 0 else 0.8))
        add(R, ts, kick, 0.115 * drive * (1.0 if b % 4 == 0 else 0.8))
    else:
        n = int(0.16 * SR)
        t = np.arange(n) / SR
        brush = lowpass(highpass(rng.standard_normal(n), 1500), 7000) * np.exp(-t * 34) + 0.5 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 55)
        place(ts, brush, 0.044 * drive, 0.55, 0.5)
    for half in (0, 1):
        n = int(0.05 * SR)
        hat = highpass(rng.standard_normal(n), 7500) * np.exp(-np.arange(n) / SR * (95 if half else 130))
        place(ts + half * EIGHTH + (0.014 if half else 0), hat, (0.017 if half else 0.011) * drive, 0.3 + 0.4 * rng.random(), 0.2)

# ---- picture cues -------------------------------------------------------------
def stamp(ts, midi):
    """A punch: soft thud with a bell on top."""
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    thud = np.sin(2 * np.pi * (74 * t + 70 * (1 - np.exp(-t * 32)) / 32)) * np.exp(-8.5 * t) * (1 - np.exp(-t * 500))
    add(L, ts, thud, 0.13)
    add(R, ts, thud, 0.13)
    place(ts, tick(1500, 0.03), 0.03, 0.5, 0.3)
    place(ts + 0.02, bell(midi), 0.05, 0.5, 0.9)
    place(ts + 0.02, bell(midi + 7, 6), 0.022, 0.5, 0.9)


def whoosh(ts, length, gain, lo=700, hi=5200, power=2.6):
    n = int(length * SR)
    t = np.arange(n) / SR
    shape = (t / length) ** power * (1 - (t / length) ** 14)
    sig = lowpass(highpass(rng.standard_normal(n), lo), hi) * shape
    add(SL, ts, sig, gain * 2.2)
    add(SR_, ts, sig, gain * 2.2)
    add(L, ts, sig, gain * 0.7)
    add(R, ts, sig, gain * 0.7)


stamp(CUE['clockIn'], 78)
stamp(CUE['clockOut'], 74)
for ts in (CUE['navCal'], CUE['navSum'], CUE['excel']):
    place(ts, tick(1700, 0.03), 0.045, 0.5, 0.4)

# 10:00 to 19:00 in a breath: nine hours tick by, rising
for k in range(18):
    u = k / 17
    ts = CUE['lapseA'] + 0.08 + (CUE['lapseB'] - CUE['lapseA'] - 0.16) * (0.5 - 0.5 * np.cos(np.pi * u))
    place(ts, bell([66, 69, 71, 74, 76, 78, 81, 83, 86][k // 2] + (0 if k % 2 == 0 else 12), 11, 0.6), 0.012 + 0.006 * u, 0.25 + 0.5 * u, 0.9)
# calendar: thirty-one days fill in
SCALE = [62, 64, 66, 69, 71]
for d in range(31):
    m = SCALE[d % 5] + 12 * (1 + d // 10)
    place(CUE['wave'] + d * 0.042, bell(m, 13, 0.5), 0.0105, 0.2 + 0.6 * (d % 7) / 6, 0.8)
# totals counting up
for k in range(30):
    place(CUE['navSum'] + 0.28 + k * 0.038, tick(1250 + k * 30, 0.018), 0.011 * (1 - k / 45), 0.3 + 0.4 * rng.random(), 0.3)
place(CUE['navSum'] + 1.42, bell(81, 5), 0.026, 0.55, 0.9)
# daily rows arriving
for k in range(16):
    place(CUE['scrollA'] + 0.3 + k * 0.045, tick(900 + k * 25, 0.016), 0.008, 0.3 + 0.4 * rng.random(), 0.3)
# sheets, phones, admin, deploy, board
whoosh(CUE['sheet'] - 0.05, 1.25, 0.03)
place(CUE['sheet'] + 1.2, bell(73, 4), 0.03, 0.62, 0.9)
whoosh(CUE['a4'] - 0.1, 0.9, 0.018, 1200, 6500)
place(CUE['a4'] + 0.8, bell(78, 5), 0.022, 0.7, 0.9)
whoosh(CUE['phones'] - 1.05, 1.1, 0.024)
for k, m in enumerate([74, 78, 81, 86, 90]):
    place(CUE['flip'] + k * 0.05, bell(m, 6.5, 1.4), 0.02 - 0.002 * k, 0.4 + 0.08 * k, 1.0)
whoosh(CUE['admin'] - 1.05, 1.1, 0.024)
for k in range(6):
    place(CUE['admin'] - 0.3 + k * 0.1, tick(1000 + k * 60, 0.02), 0.012, 0.3 + 0.08 * k, 0.4)
place(CUE['mark'], bell(69, 4.5), 0.03, 0.4, 0.9)
place(CUE['mark'], bell(76, 6), 0.016, 0.45, 0.9)
whoosh(CUE['deploy'] - 1.05, 1.1, 0.024)
for k in range(17):
    place(CUE['deploy'] + 0.02 + k * 0.72 / 17 + rng.random() * 0.006, tick(2200, 0.016), 0.012, 0.6, 0.25)
for k, m in enumerate([69, 71, 74, 76, 78, 81]):
    place(CUE['steps'] + k * CUE['step'], bell(m + 12, 7, 1.0), 0.024, 0.55 + 0.03 * k, 0.9)
whoosh(CUE['board'], 1.2, 0.028, 500, 4200, 2.0)
place(CUE['end'] + 0.1, bell(86, 3.2, 2.6), 0.03, 0.5, 1.0)
place(CUE['end'] + 0.1, bell(93, 4.2, 2.2), 0.014, 0.5, 1.0)


def reverb(x, seed):
    n = int(3.2 * SR)
    r = np.random.default_rng(seed)
    ir = r.standard_normal(n) * np.exp(-np.arange(n) / SR * 2.1)
    ir[: int(0.014 * SR)] = 0
    ir = highpass(lowpass(ir, 5600, 1), 180, 1)
    m = len(x) + n
    y = np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)[: len(x)]
    return y / np.sqrt(np.sum(ir ** 2))


L += reverb(SL, 1) * 0.5
R += reverb(SR_, 2) * 0.5
mix = np.stack([highpass(L, 30), highpass(R, 30)], 1)
fade = np.ones(N)
fade[: int(0.03 * SR)] = np.linspace(0, 1, int(0.03 * SR))
tail = int(1.5 * SR)
fade[-tail:] = (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, tail))) ** 1.3
mix *= fade[:, None]
mix = np.tanh(mix * 1.6) / 1.6
mix *= 0.85 / np.max(np.abs(mix))

out = sys.argv[1] if len(sys.argv) > 1 else 'score.wav'
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype('<i2').tobytes())

# objective checks, since nobody listens during the build
rms = 20 * np.log10(np.sqrt(np.mean(mix ** 2)))
spec = np.abs(np.fft.rfft(mix.mean(1))) ** 2
f = np.fft.rfftfreq(N, 1 / SR)
band = lambda lo, hi: 10 * np.log10(spec[(f >= lo) & (f < hi)].sum() / spec.sum())
print(f'peak {20 * np.log10(np.max(np.abs(mix))):.1f} dBFS, rms {rms:.1f} dBFS, L/R correlation {np.corrcoef(mix[:, 0], mix[:, 1])[0, 1]:.2f}')
print(f'bands dB rel total: sub<80 {band(0, 80):.1f}, 80-300 {band(80, 300):.1f}, 300-2k {band(300, 2000):.1f}, 2k-8k {band(2000, 8000):.1f}, >8k {band(8000, 24000):.1f}')
for a in np.arange(0, DUR, BAR):
    seg = mix[int(a * SR):int(min(DUR, a + BAR) * SR)]
    print(f'{a:5.1f}s rms {20 * np.log10(np.sqrt(np.mean(seg ** 2)) + 1e-9):6.1f} dBFS  peak {20 * np.log10(np.max(np.abs(seg)) + 1e-9):6.1f}')
