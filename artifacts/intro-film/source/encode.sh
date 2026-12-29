#!/bin/sh
# Final encode: joins the lossless RGB segments from render.mjs, converts to
# BT.709 4:2:0 and muxes the score. Two passes at a fixed bitrate keep the file
# under GitHub's 10 MB attachment limit (39.2 s at 1800k + 128k audio = 9.5 MB).
#
#   FFMPEG=<ffmpeg> sh source/encode.sh <segments dir> <score.wav> <out.mp4> [video bitrate=1800k]
set -eu
dir=$1; score=$2; out=$3; rate=${4:-1800k}
for f in "$dir"/seg-*.mkv; do printf "file '%s'\n" "$f"; done > "$dir/list.txt"
vf="scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p"
x="colorprim=bt709:transfer=bt709:colormatrix=bt709:aq-mode=3"
tags="-color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv"
"$FFMPEG" -y -hide_banner -loglevel error -f concat -safe 0 -i "$dir/list.txt" -an -vf "$vf" -c:v libx264 -preset slower \
  -b:v "$rate" -x264-params "$x" -pass 1 -passlogfile "$dir/pass" -r 60 -f mp4 /dev/null
"$FFMPEG" -y -hide_banner -loglevel error -f concat -safe 0 -i "$dir/list.txt" -i "$score" -map 0:v -map 1:a -vf "$vf" \
  -c:v libx264 -preset slower -b:v "$rate" -x264-params "$x" -pass 2 -passlogfile "$dir/pass" -profile:v high -r 60 $tags \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11" -ar 48000 -c:a aac -b:a 128k -movflags +faststart -shortest "$out"
ls -l "$out"
