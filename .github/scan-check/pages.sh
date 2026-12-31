set -u
C=$PWD/.github/scan-check; W=$PWD/pages; mkdir -p $W out/pages /tmp/m; cp $C/* /tmp/m/
python3 $C/pieces.py $W/truth; cd /tmp/m && npm init -y >/dev/null && npm i --ignore-scripts --no-audit --no-fund verovio@6.4.1 playwright-core@1.55.0 >/dev/null; cd - >/dev/null
M=https://www.mutopiaproject.org/ftp/BachJS
curl -sSfL -o $W/minuet.pdf $M/BWVAnh114/anna-magdalena-04/anna-magdalena-04-let.pdf; curl -sSfL -o out/minuet.mid $M/BWVAnh114/anna-magdalena-04/anna-magdalena-04.mid
curl -sSfL -o /tmp/c.zip $M/BWV1007/bwv1007/bwv1007-let-pdfs.zip; curl -sSfL -o /tmp/d.zip $M/BWV1007/bwv1007/bwv1007-mids.zip; mkdir -p /tmp/cello out/cello-mids; unzip -qo /tmp/c.zip -d /tmp/cello; unzip -qjo /tmp/d.zip -d out/cello-mids
find /tmp/cello out/cello-mids -type f; F=$(find /tmp/cello -iname '*menuet*.pdf' -o -iname '*minuet*.pdf' | head -1); [ -n "$F" ] || F=$(find /tmp/cello -name '*.pdf' | sort | head -1); echo "using $F"; cp "$F" $W/cello-suite.pdf
UA='Mozilla/5.0 (X11; Linux x86_64) sheet-music-check'; WM=https://commons.wikimedia.org/wiki/Special:FilePath
curl -sSfL -A "$UA" -o $W/dykes.jpg "$WM/Nearer,_my_God,_to_Thee_(Dykes).jpg"; curl -sSfL -A "$UA" -o $W/gutenberg.png "$WM/Nearer,_My_God,_to_Thee_-_Project_Gutenberg_eText_21566.png"
curl -sSfL -o $W/elise.pdf https://www.mutopiaproject.org/ftp/BeethovenLv/WoO59/fur_Elise_WoO59/fur_Elise_WoO59-let.pdf; curl -sSfL -o out/elise.mid https://www.mutopiaproject.org/ftp/BeethovenLv/WoO59/fur_Elise_WoO59/fur_Elise_WoO59.mid
sudo apt-get install -yq poppler-utils >/dev/null; pdftoppm -r 200 -png -singlefile $W/minuet.pdf $W/minuet; file $W/*
node /tmp/m/make.mjs $W $PWD/out/pages; python3 $C/extra.py $W; cp $W/*.pdf out/pages/; ls -la $W
