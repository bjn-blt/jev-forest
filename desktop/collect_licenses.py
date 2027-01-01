"""Keep installed third-party license texts alongside the desktop distribution."""
import importlib.metadata
import json
import shutil
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
output = root / 'desktop' / 'build' / 'license-texts'
output.mkdir(parents=True, exist_ok=True)


def copy_license(source: Path, destination: Path) -> None:
    if source.is_file():
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)


# A developer's environment may contain unrelated packages. Only include the
# pinned project dependencies and the Python runtime.
requirements = [root / 'backend' / 'requirements.lock.txt', root / 'desktop' / 'requirements-build.txt']
for requirement in (line for lockfile in requirements for line in lockfile.read_text().splitlines()):
    if not requirement.strip() or requirement.startswith('#'):
        continue
    distribution = importlib.metadata.distribution(requirement.split('==')[0])
    name = distribution.metadata['Name']
    for file in distribution.files or []:
        # packaging.licenses is executable code. Matching a parent folder named
        # "licenses" can accidentally copy bytecode containing local build paths.
        if file.is_absolute() or '..' in file.parts or '__pycache__' in file.parts:
            continue
        if file.name.lower().startswith(('license', 'copying', 'notice', 'authors')) or (
            any(part.endswith('.dist-info') for part in file.parts) and 'licenses' in file.parts
        ):
            copy_license(Path(distribution.locate_file(file)), output / 'python' / name / file)

python_license = Path(sys.base_prefix) / 'LICENSE.txt'
copy_license(python_license, output / 'python' / 'Python-LICENSE.txt')
lock = json.loads((root / 'frontend' / 'package-lock.json').read_text(encoding='utf-8'))
for package, info in lock['packages'].items():
    if not package or info.get('dev') or '..' in Path(package).parts:
        continue
    folder = root / 'frontend' / package
    if folder.is_dir():
        for file in folder.iterdir():
            if file.name.lower().startswith(('license', 'copying', 'notice')):
                copy_license(file, output / 'frontend' / package / file.name)
print(f'Collected {sum(1 for file in output.rglob("*") if file.is_file())} license files')
