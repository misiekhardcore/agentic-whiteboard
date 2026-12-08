#!/usr/bin/env python3
import json
import re
import sys

KEEP = (
    "eslint-disable",
    "eslint-enable",
    "eslint-env",
    "@ts-expect-error",
    "@ts-ignore",
    "prettier-ignore",
    "istanbul",
    "tslint:",
    "global ",
    "exported ",
)


def keep(text):
    if any(marker in text for marker in KEEP):
        return True
    return text.strip().startswith("/ <reference")


def main():
    comments = json.load(open(sys.argv[1]))
    by_file = {}
    for comment in comments:
        by_file.setdefault(comment["file"], []).append(comment)

    removed = 0
    changed = []
    for path, items in by_file.items():
        source = open(path, encoding="utf-8").read()
        lines = source.split("\n")
        drop = set()
        skipped = []
        for comment in items:
            if keep(comment["text"]):
                continue
            start, end = comment["start"], comment["end"]
            block = lines[start - 1 : end]
            first, last = block[0], block[-1]
            if comment["kind"] == "line":
                if first.strip().startswith("//"):
                    drop.update(range(start, end + 1))
                else:
                    skipped.append(comment)
                continue
            before = first[: first.find("/*")] if "/*" in first else ""
            after = last[last.rfind("*/") + 2 :] if "*/" in last else ""
            if before.strip() in ("", "{") and after.strip() in ("", "}"):
                if before.strip() == "{" and after.strip() == "":
                    if not last.strip().endswith("*/}"):
                        skipped.append(comment)
                        continue
                drop.update(range(start, end + 1))
            else:
                skipped.append(comment)
        for comment in skipped:
            print("SKIPPED", path, comment["start"], comment["text"][:60])
        if drop:
            text = "\n".join(line for number, line in enumerate(lines, 1) if number not in drop)
            text = re.sub(r"\n{3,}", "\n\n", text)
            if not text.endswith("\n"):
                text += "\n"
            open(path, "w", encoding="utf-8").write(text)
            removed += len(drop)
            changed.append(path)

    print("files changed:", len(changed), "lines removed:", removed)


if __name__ == "__main__":
    main()
