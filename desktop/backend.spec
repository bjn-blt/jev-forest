from PyInstaller.utils.hooks import copy_metadata
from pathlib import Path

root = Path(SPECPATH).parent
metadata = copy_metadata('typesafe-sdk', recursive=True)
a = Analysis(
    [str(root / 'backend' / 'app' / 'desktop.py')],
    pathex=[str(root / 'backend')],
    datas=metadata,
    hiddenimports=[
        'uvicorn.logging', 'uvicorn.protocols.http.h11_impl',
        'uvicorn.lifespan.on', 'uvicorn.loops.asyncio', 'anyio._backends._asyncio',
    ],
    excludes=['pytest', 'ruff', 'tkinter', 'PIL'],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='jev-backend',
          debug=False, strip=False, upx=False, console=True)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name='jev-backend')
