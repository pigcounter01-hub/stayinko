"""Cold backups of the Windows Docker-based StayInKo local stack."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import tomllib
from uuid import uuid4
from zipfile import BadZipFile, ZIP_STORED, ZipFile

PROJECT_LABEL = "com.supabase.cli.project"
RESTORE_LABEL = "io.stayinko.restore"
VOLUMES = {"database.tar.gz": "db", "uploads.tar.gz": "storage"}
HELPER = "alpine:3.22"


def docker(*args, **kwargs):
    return subprocess.run(["docker", *args], check=True, **kwargs)


def docker_output(*args):
    return docker(*args, stdout=subprocess.PIPE, text=True).stdout.strip()


def project(config):
    settings = tomllib.loads(config.read_text(encoding="utf-8"))
    identifier = settings.get("project_id", "")
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", identifier):
        raise ValueError("The Supabase config must have a valid local project_id.")
    if not settings.get("storage", {}).get("enabled"):
        raise ValueError("The local project must have Storage enabled.")
    return identifier, settings["db"]["major_version"]


def volume_name(identifier, kind):
    return f"supabase_{kind}_{identifier}"


def volume_labels(volume):
    return json.loads(docker_output("volume", "inspect", "--format", "{{json .Labels}}", volume)) or {}


def assert_idle(volume):
    if docker_output("ps", "--quiet", "--filter", f"volume={volume}"):
        raise ValueError(f"{volume} is in use. Stop the local Supabase project first.")


def transfer(volume, archive, restore):
    mount = f"type=volume,src={volume},dst=/snapshot,volume-nocopy"
    if restore:
        with archive.open("rb") as stream:
            docker("run", "--rm", "--interactive", "--network", "none", "--mount", mount, HELPER,
                   "tar", "-xzpf", "-", "-C", "/snapshot", stdin=stream)
    else:
        with archive.open("wb") as stream:
            docker("run", "--rm", "--network", "none", "--mount", mount + ",readonly", HELPER,
                   "tar", "-czf", "-", "-C", "/snapshot", ".", stdout=stream)


def backup(identifier, major, output, staging):
    if output.exists():
        raise ValueError("Choose a new backup filename.")
    volumes = {name: volume_name(identifier, kind) for name, kind in VOLUMES.items()}
    for volume in volumes.values():
        if volume_labels(volume).get(PROJECT_LABEL) != identifier:
            raise ValueError(f"{volume} is not labeled as part of the selected local project.")
        assert_idle(volume)
    for name, volume in volumes.items():
        transfer(volume, staging / name, restore=False)
    for volume in volumes.values():
        assert_idle(volume)

    with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as temporary:
        pending = Path(temporary.name)
    try:
        with ZipFile(pending, "w", compression=ZIP_STORED) as archive:
            archive.writestr("manifest.json", json.dumps({
                "format": 1, "project": identifier, "postgres_major": major,
            }))
            for name in volumes:
                archive.write(staging / name, name)
        # Reserve the destination without overwriting an earlier backup.
        with output.open("xb"):
            pass
        try:
            os.replace(pending, output)
        except OSError:
            output.unlink(missing_ok=True)
            raise
    finally:
        pending.unlink(missing_ok=True)


def restore(identifier, major, source, staging):
    with ZipFile(source) as archive:
        if sorted(archive.namelist()) != sorted(["manifest.json", *VOLUMES]):
            raise ValueError("Unexpected contents in the backup ZIP.")
        manifest = json.loads(archive.read("manifest.json"))
        if manifest.get("format") != 1 or manifest.get("postgres_major") != major:
            raise ValueError("Use the backup format and PostgreSQL major version of the source.")
        if manifest.get("project") == identifier:
            raise ValueError("Restore into a different local project ID.")
        for name in VOLUMES:
            with archive.open(name) as reader, (staging / name).open("wb") as writer:
                shutil.copyfileobj(reader, writer)

    existing = set(docker_output("volume", "ls", "--format", "{{.Name}}").splitlines())
    targets = {name: volume_name(identifier, kind) for name, kind in VOLUMES.items()}
    if existing.intersection(targets.values()):
        raise ValueError("The target already has data volumes. Choose a fresh local project ID.")
    created = []
    attempt = uuid4().hex
    try:
        for name, volume in targets.items():
            docker_output("volume", "create", "--label", f"{PROJECT_LABEL}={identifier}",
                          "--label", f"com.docker.compose.project={identifier}",
                          "--label", f"{RESTORE_LABEL}={attempt}", volume)
            if volume_labels(volume).get(RESTORE_LABEL) != attempt:
                raise ValueError(f"{volume} already exists. Choose a fresh project ID.")
            created.append(volume)
            assert_idle(volume)
            transfer(volume, staging / name, restore=True)
    except (OSError, ValueError, subprocess.CalledProcessError, KeyboardInterrupt):
        for volume in created:
            subprocess.run(["docker", "volume", "rm", volume], check=False)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["backup", "restore"])
    parser.add_argument("archive", type=Path)
    parser.add_argument("--config", type=Path, default=Path("supabase/config.toml"))
    args = parser.parse_args()
    try:
        identifier, major = project(args.config)
        with tempfile.TemporaryDirectory(prefix="stayinko-backup-") as folder:
            handler = backup if args.action == "backup" else restore
            handler(identifier, major, args.archive.resolve(), Path(folder))
        print(f"{args.action.capitalize()} complete for {identifier}.")
    except (OSError, ValueError, KeyError, BadZipFile, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
