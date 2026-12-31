# Test files beyond the drawn pages: a compressed score, and a photo that a phone saved sideways (EXIF orientation 6).
import sys, zipfile, struct
W = sys.argv[1]
z = zipfile.ZipFile(f'{W}/melody.mxl', 'w', zipfile.ZIP_DEFLATED)
z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container><rootfiles><rootfile full-path="melody.musicxml"/></rootfiles></container>')
z.write(f'{W}/truth/melody.musicxml', 'melody.musicxml'); z.close()
open(f'{W}/melody.musicxml', 'wb').write(open(f'{W}/truth/melody.musicxml', 'rb').read())
j = open(f'{W}/hymn-turned.jpg', 'rb').read(); assert j[:2] == b'\xff\xd8'
tiff = b'MM\x00\x2a\x00\x00\x00\x08' + struct.pack('>HHHIHHI', 1, 0x0112, 3, 1, 6, 0, 0)
app1 = b'Exif\x00\x00' + tiff
open(f'{W}/hymn-sideways.jpg', 'wb').write(j[:2] + b'\xff\xe1' + struct.pack('>H', len(app1) + 2) + app1 + j[2:])
