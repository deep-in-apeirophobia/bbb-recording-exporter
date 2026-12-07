#!/usr/bin/env bash
# Generates a 30s synthetic BBB "presentation" recording: 2 slides, annotations
# (incl. a multi-step shape and an undo), cursor, pan/zoom, chat, a screen share,
# and a webcams.webm with a test pattern + 440 Hz tone. Needs ffmpeg + ImageMagick.
set -euo pipefail
ROOT="${1:?usage: make-fixture.sh <www-root>}"
ID=183f0bf3a0982a127bdb8161e0c44eb696b3e75c-1700000000000
R="$ROOT/presentation/$ID"
# ImageMagick 7 ships `magick`; Ubuntu's IM6 only has `convert`.
IM=$(command -v magick || command -v convert)
# Some ImageMagick builds have no default font; point at any sans font fontconfig knows.
FONT_ARGS=()
if FONT=$(fc-match -f '%{file}' sans 2>/dev/null) && [ -f "$FONT" ]; then FONT_ARGS=(-font "$FONT"); fi
mkdir -p "$R/presentation/pres1" "$R/video" "$R/deskshare"
cd "$R"
for i in 1 2; do
  "$IM" -size 1600x900 xc:white "${FONT_ARGS[@]}" -fill '#4f46e5' -draw "rectangle 0,0 1600,140" \
    -fill black -pointsize 90 -draw "text 120,450 'Slide $i: Eigenvalues'" \
    -pointsize 50 -draw "text 120,600 'Bullet point A   Bullet point B'" "presentation/pres1/slide-$i.png"
done
cat > metadata.xml <<EOF
<recording><id>$ID</id><meta><meetingName>E2E Test Lecture</meetingName></meta><playback><format>presentation</format><duration>30000</duration></playback></recording>
EOF
cat > shapes.svg <<'EOF'
<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" viewBox="0 0 1600 900">
  <image id="image1" class="slide" in="0.0" out="12.0" xlink:href="presentation/pres1/slide-1.png" width="1600" height="900" x="0" y="0" style="visibility:hidden"/>
  <g class="canvas" id="canvas1" image="image1" display="none">
    <g id="d1" class="shape" timestamp="3.0" undo="-1" shape="s1" style="stroke:#ff0000;stroke-width:12;visibility:hidden;fill:none"><path d="M200 700 L 600 760"/></g>
    <g id="d2" class="shape" timestamp="4.0" undo="-1" shape="s1" style="stroke:#ff0000;stroke-width:12;visibility:hidden;fill:none"><path d="M200 700 L 1200 780"/></g>
    <g id="d3" class="shape" timestamp="5.0" undo="9.0" shape="s2" style="stroke:#00aa00;stroke-width:8;visibility:hidden;fill:none"><rect x="1100" y="200" width="300" height="200"/></g>
  </g>
  <image id="image2" class="slide" in="12.0" out="18.0" xlink:href="presentation/deskshare.png" width="1280" height="720" x="0" y="0" style="visibility:hidden"/>
  <image id="image3" class="slide" in="18.0" out="30.0" xlink:href="presentation/pres1/slide-2.png" width="1600" height="900" x="0" y="0" style="visibility:hidden"/>
</svg>
EOF
cat > panzooms.xml <<'EOF'
<recording><event timestamp="0.0"><viewBox>0 0 1600 900</viewBox></event><event timestamp="18.0"><viewBox>0 0 1600 900</viewBox></event><event timestamp="24.0"><viewBox>0 300 800 450</viewBox></event></recording>
EOF
cat > cursor.xml <<'EOF'
<recording><event timestamp="1.0"><cursor>0.3 0.5</cursor></event><event timestamp="2.0"><cursor>0.6 0.5</cursor></event><event timestamp="8.0"><cursor>-1 -1</cursor></event></recording>
EOF
cat > deskshare.xml <<'EOF'
<recording><event start_timestamp="12.0" stop_timestamp="18.0" video_width="1280" video_height="720"/></recording>
EOF
cat > slides_new.xml <<'EOF'
<popcorn>
<chattimeline in="2.0" direction="down" name="Alice" message="Hi professor!" target="chat"/>
<chattimeline in="3.5" direction="down" name="Bob" message="Can you go back to the definition of eigenvectors please? I missed the part about the characteristic polynomial" target="chat"/>
<chattimeline in="5.0" direction="down" name="Carol" message="link: &lt;a href=&quot;https://example.com/notes&quot;&gt;https://example.com/notes&lt;/a&gt;" target="chat"/>
<chattimeline in="20.0" direction="down" name="Dave" message="thanks!" target="chat"/>
</popcorn>
EOF
ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=640x480:rate=15:duration=30 \
  -f lavfi -i "sine=frequency=440:duration=30:sample_rate=48000" -c:v libvpx -b:v 300k -c:a libopus -ac 1 video/webcams.webm
ffmpeg -loglevel error -y -f lavfi -i "smptebars=size=1280x720:rate=10:duration=30" -c:v libvpx -b:v 300k deskshare/deskshare.webm
echo "fixture written to $R"
