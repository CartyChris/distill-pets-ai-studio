"""Shared validation and artifact handling for the terminal bridge."""

from contextlib import contextmanager
import json
from pathlib import Path
import shutil


class BridgeError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise BridgeError(message)


def read_bytes(path):
    with Path(path).open("rb") as handle:
        data = handle.read(16 * 1024 * 1024 + 1)
    require(len(data) <= 16 * 1024 * 1024, f"{path} exceeds 16 MiB")
    return data


def read_json(path):
    return json.loads(read_bytes(path).decode("utf-8-sig"))


@contextmanager
def new_directory(path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.mkdir(exist_ok=False)
    try:
        yield path
    except BaseException:
        shutil.rmtree(path)
        raise


def copy_new_file(source, target):
    target = Path(target)
    with Path(source).open("rb") as reader:
        writer = target.open("xb")
        try:
            with writer:
                shutil.copyfileobj(reader, writer, length=4 * 1024 * 1024)
        except BaseException:
            target.unlink()
            raise
