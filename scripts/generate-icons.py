"""Rebuild the checked-in Windows artwork from public/icon.svg using PySide6."""
from pathlib import Path
import struct
from PySide6.QtCore import QByteArray, QBuffer, QIODevice, Qt
from PySide6.QtGui import QImage, QPainter
from PySide6.QtSvg import QSvgRenderer

root = Path(__file__).resolve().parents[1]
renderer = QSvgRenderer(str(root / 'public' / 'icon.svg'))
if not renderer.isValid():
    raise ValueError('Invalid SVG icon')
out = root / 'build'
out.mkdir(exist_ok=True)
sizes = (16, 24, 32, 48, 64, 128, 256)
headers, images = [], []
offset = 6 + 16 * len(sizes)
for size in (*sizes, 512):
    image = QImage(size, size, QImage.Format.Format_ARGB32_Premultiplied)
    image.fill(Qt.GlobalColor.transparent)
    painter = QPainter(image)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    renderer.render(painter)
    painter.end()
    data = QByteArray()
    buffer = QBuffer(data)
    buffer.open(QIODevice.OpenModeFlag.WriteOnly)
    if not image.save(buffer, 'PNG'):
        raise ValueError('PNG export failed')
    png = bytes(data)
    if size == 512:
        (out / 'icon.png').write_bytes(png)
    else:
        headers.append(struct.pack('<BBBBHHII', size % 256, size % 256, 0, 0, 1, 32, len(png), offset))
        images.append(png)
        offset += len(png)
(out / 'icon.ico').write_bytes(struct.pack('<HHH', 0, 1, len(sizes)) + b''.join(headers + images))
