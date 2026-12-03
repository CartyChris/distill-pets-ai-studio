#!/usr/bin/env python3
"""Package the built Studio as ad hoc signed macOS applications."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import plistlib
import shutil
import struct
import subprocess
import sys
import tempfile
from urllib.request import urlopen
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
PRODUCT = 'Distill Pets AI Studio'
ELECTRON = '45.6.0'
BUNDLE = 'io.github.cartychris.distillpetsstudio'
ARCHIVES = {
    'arm64': ('991f1fd0f39a7583f5699db441b706972b9dc8a7bfebf729f0ce1de8e4f49a41', 0x0100000C),
    'x64': ('46449a1acf41cb4e42a6439007051af20217df58c71db7edd502f2f749ddffa4', 0x01000007),
}
APP_FILES = (
    'dist', 'build/backend.mjs', 'portable/server.mjs', 'portable/http.mjs',
    'desktop/main.mjs', 'desktop/preload.cjs', 'desktop/workspace-sync.mjs',
    'desktop/local-models.mjs', 'src/local-model-id.js',
)


def execute(args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def checksum(filename):
    with filename.open('rb') as contents:
        return hashlib.file_digest(contents, 'sha256').hexdigest()


def get_runtime(architecture, cache):
    basename = f'electron-v{ELECTRON}-darwin-{architecture}.zip'
    location = cache / basename
    expected = ARCHIVES[architecture][0]
    if location.exists() and checksum(location) == expected:
        return location
    with tempfile.NamedTemporaryFile(dir=cache, delete=False) as tempfile_handle:
        temporary = Path(tempfile_handle.name)
        try:
            source = f'https://github.com/electron/electron/releases/download/v{ELECTRON}/{basename}'
            with urlopen(source, timeout=90) as incoming:
                shutil.copyfileobj(incoming, tempfile_handle)
            tempfile_handle.flush()
            if checksum(temporary) != expected:
                raise RuntimeError(f'Electron checksum mismatch for {architecture}.')
            temporary.replace(location)
        finally:
            temporary.unlink(missing_ok=True)
    return location


def install_studio(payload, version, electron_directory):
    payload.mkdir()
    for item in APP_FILES:
        source = ROOT / item
        target = payload / item
        target.parent.mkdir(parents=True, exist_ok=True)
        if source.is_dir():
            shutil.copytree(source, target)
        else:
            shutil.copy2(source, target)
    package = {'name': 'distill-pets-ai-studio', 'productName': PRODUCT, 'version': version, 'private': True,
               'type': 'module', 'main': 'desktop/main.mjs', 'author': 'CartyChris'}
    (payload / 'package.json').write_text(json.dumps(package, indent=2) + '\n', encoding='utf-8')
    notices = payload / 'notices'
    notices.mkdir()
    for filename in ('LICENSE', 'LICENSES.chromium.html'):
        shutil.copy2(electron_directory / filename, notices / filename)
    for filename in ('THIRD_PARTY_NOTICES.md', 'AGENTS.md'):
        shutil.copy2(ROOT / filename, payload / filename)


def verify_adhoc(executable, info_plist, code_resources, architecture):
    """Verify the ad hoc CodeDirectory without requiring a CMS certificate."""
    magic, cpu, _, _, count, _, _, _ = struct.unpack_from('<8I', executable)
    if magic != 0xFEEDFACF or cpu != ARCHIVES[architecture][1]:
        raise RuntimeError('The app contains a binary for the wrong Mac processor.')
    cursor = 32
    signature = None
    for _ in range(count):
        command, size = struct.unpack_from('<2I', executable, cursor)
        if command == 0x1D:  # LC_CODE_SIGNATURE
            offset, length = struct.unpack_from('<2I', executable, cursor + 8)
            signature = executable[offset:offset + length]
            break
        cursor += size
    if not signature:
        raise RuntimeError('The application executable is missing its code signature.')
    signature_magic, _, entries = struct.unpack_from('>3I', signature)
    if signature_magic != 0xFADE0CC0:
        raise RuntimeError('The application has an unrecognized Mach-O signature.')
    directory = None
    for index in range(entries):
        kind, offset = struct.unpack_from('>2I', signature, 12 + index * 8)
        if kind == 0:
            directory = signature[offset:]
            break
    if not directory:
        raise RuntimeError('The application is missing its primary CodeDirectory.')
    magic, _, _, flags, first_hash, _, special_slots, code_slots, code_limit = struct.unpack_from('>9I', directory)
    hash_size, hash_type, _, page_bits = struct.unpack_from('>4B', directory, 36)
    algorithms = {1: 'sha1', 2: 'sha256', 3: 'sha256', 4: 'sha384', 5: 'sha512'}
    if magic != 0xFADE0C02 or not flags & 2 or hash_type not in algorithms or not 8 <= page_bits <= 16:
        raise RuntimeError('The application signature is not a supported ad hoc signature.')
    page_size = 1 << page_bits
    if code_slots != (code_limit + page_size - 1) // page_size or code_limit > len(executable) or special_slots < 3:
        raise RuntimeError('The application signature has an invalid page or resource table.')
    for index in range(code_slots):
        begin = index * page_size
        verify_signature_slot(directory, first_hash, hash_size, algorithms[hash_type], index,
                              executable[begin:min(begin + page_size, code_limit)])
    verify_signature_slot(directory, first_hash, hash_size, algorithms[hash_type], -1, info_plist)
    verify_signature_slot(directory, first_hash, hash_size, algorithms[hash_type], -3, code_resources)


def verify_signature_slot(directory, first_hash, hash_size, algorithm, index, signed_data):
    start = first_hash + index * hash_size
    expected = hashlib.new(algorithm, signed_data).digest()[:hash_size]
    if expected != directory[start:start + hash_size]:
        raise RuntimeError(f'The application signature does not match at CodeDirectory slot {index}.')


def verify_archive(archive, architecture, version):
    top = f'{PRODUCT}.app/Contents/'
    with ZipFile(archive) as packaged:
        corrupt = packaged.testzip()
        if corrupt:
            raise RuntimeError(f'Archive integrity failed for {corrupt}.')
        info_bytes = packaged.read(top + 'Info.plist')
        info = plistlib.loads(info_bytes)
        if info['CFBundleIdentifier'] != BUNDLE or info['CFBundleShortVersionString'] != version:
            raise RuntimeError('The packaged app identity is incorrect.')
        executable = packaged.read(top + 'MacOS/' + info['CFBundleExecutable'])
        resources = packaged.read(top + '_CodeSignature/CodeResources')
        verify_adhoc(executable, info_bytes, resources, architecture)
        payload = top + 'Resources/app/'
        for item in ('dist/index.html', *APP_FILES[1:]):
            packaged.getinfo(payload + item)
        if not any(name.startswith(payload + 'dist/assets/') and name.endswith('.wasm') for name in packaged.namelist()):
            raise RuntimeError('The Rust learning core is missing.')


def package(architecture, args, version):
    source = get_runtime(architecture, args.cache)
    with tempfile.TemporaryDirectory(prefix='distill-macos-') as work:
        directory = Path(work)
        execute(['unzip', '-q', source, '-d', directory])
        bundle = directory / f'{PRODUCT}.app'
        (directory / 'Electron.app').rename(bundle)
        contents = bundle / 'Contents'
        with (contents / 'Info.plist').open('rb') as file:
            info = plistlib.load(file)
        info.update({
            'CFBundleIdentifier': BUNDLE, 'CFBundleDisplayName': PRODUCT, 'CFBundleName': PRODUCT,
            'CFBundleShortVersionString': version, 'CFBundleVersion': version,
            'NSHumanReadableCopyright': 'Created by CartyChris. Implementation assistance by Codex.',
            'CFBundleIconFile': 'distill-pets.icns', 'LSApplicationCategoryType': 'public.app-category.productivity',
        })
        with (contents / 'Info.plist').open('wb') as file:
            plistlib.dump(info, file)
        # Native Icon Composer / iconutil is unnecessary for a single 512 px PNG rep.
        png = (ROOT / 'public/icons/pip-512.png').read_bytes()
        icon = b'ic09' + struct.pack('>I', len(png) + 8) + png
        (contents / 'Resources/distill-pets.icns').write_bytes(b'icns' + struct.pack('>I', len(icon) + 8) + icon)
        (contents / 'Resources/default_app.asar').unlink(missing_ok=True)
        install_studio(contents / 'Resources/app', version, directory)
        if sys.platform == 'darwin' and not args.rcodesign:
            execute(['codesign', '--force', '--deep', '--sign', '-', bundle])
            execute(['codesign', '--verify', '--deep', '--strict', bundle])
        else:
            execute([args.rcodesign, 'sign', bundle], stdout=subprocess.DEVNULL)
        archive = args.output / f'Distill-Pets-AI-Studio-{version}-macOS-{architecture}.zip'
        pending = archive.with_suffix('.building.zip')
        pending.unlink(missing_ok=True)
        try:
            execute(['zip', '-qry', pending, bundle.name], cwd=directory)
            verify_archive(pending, architecture, version)
            pending.replace(archive)
        finally:
            pending.unlink(missing_ok=True)
        print(f'{archive} ({checksum(archive)})', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'build/desktop')
    parser.add_argument('--cache', type=Path, default=ROOT / 'build/electron-runtime')
    parser.add_argument('--arch', action='append', choices=ARCHIVES, dest='architectures')
    parser.add_argument('--rcodesign', help='path to rcodesign for cross-platform ad hoc signing')
    parser.add_argument('--version', help='override the application version in package.json')
    args = parser.parse_args()
    args.output = args.output.resolve()
    args.cache = args.cache.resolve()
    args.rcodesign = args.rcodesign or shutil.which('rcodesign')
    if sys.platform != 'darwin' and not args.rcodesign:
        parser.error('cross-platform packaging requires rcodesign; pass --rcodesign or put it on PATH')
    for required in ('dist/index.html', *APP_FILES[1:]):
        if not (ROOT / required).is_file():
            parser.error(f'missing {required}; complete npm run build before packaging')
    version = args.version or json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    architectures = args.architectures or list(ARCHIVES)
    args.output.mkdir(parents=True, exist_ok=True)
    args.cache.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=len(architectures)) as pool:
        for result in [pool.submit(package, arch, args, version) for arch in set(architectures)]:
            result.result()


if __name__ == '__main__':
    main()
