"""Build the installer ZIP without including local configuration or secrets."""
import argparse
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
FILES = (
    'INSTALL.cmd', 'Install.ps1', 'UPDATE RELAY.cmd', 'Update.ps1', 'relay.py', 'requirements.txt', 'README.md',
    'START RELAY.cmd', 'SETUP CAMERA.cmd', 'TEST CAMERA.cmd', 'SHOW CODE.cmd',
    'RESET CODE.cmd', 'ALLOW PRIVATE FIREWALL.cmd', 'Firewall.ps1',
)

def build(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(path, 'w', compression=ZIP_DEFLATED) as package:
        for name in FILES:
            package.write(ROOT / name, name)
    with ZipFile(path) as package:
        assert set(package.namelist()) == set(FILES)
        assert package.testzip() is None
    print(path.resolve())

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    build(parser.parse_args().output)
