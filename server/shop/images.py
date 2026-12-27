from io import BytesIO
from pathlib import Path

from django.core.files.base import ContentFile
from PIL import Image, ImageOps


def shrink(field, side=1200):
    """Новое фото с телефона уменьшаем и сохраняем в WebP, чтобы сайт открывался быстро. Уже сохранённые не трогаем."""
    if not field or field._committed:
        return
    img = ImageOps.exif_transpose(Image.open(field.file))
    icc = img.info.get('icc_profile')
    img = img.convert('RGBA' if 'A' in img.getbands() or 'transparency' in img.info else 'RGB')
    img.thumbnail((side, side))
    out = BytesIO()
    img.save(out, 'WEBP', quality=85, icc_profile=icc)
    field.save(Path(field.name).stem + '.webp', ContentFile(out.getvalue()), save=False)
