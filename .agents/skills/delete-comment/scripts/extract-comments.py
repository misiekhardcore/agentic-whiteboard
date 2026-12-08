#!/usr/bin/env python3
import argparse
import json
import os
import re

EXTS = (".ts", ".tsx", ".mts", ".cts")
SKIP_DIRS = {
    "node_modules",
    ".next",
    "dist",
    "build",
    ".git",
    "coverage",
    "playwright-report",
    "test-results",
    "blob-report",
}


def files(roots):
    for root in roots:
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
            for name in sorted(filenames):
                if name.endswith(EXTS):
                    yield os.path.join(dirpath, name)


def scan(src):
    out = []
    i, n = 0, len(src)
    prev = ""
    while i < n:
        char = src[i]
        if char in "'\"":
            quote = char
            i += 1
            while i < n:
                if src[i] == "\\":
                    i += 2
                    continue
                if src[i] == quote:
                    i += 1
                    break
                i += 1
            prev = "string"
            continue
        if char == "`":
            i += 1
            while i < n:
                if src[i] == "\\":
                    i += 2
                    continue
                if src[i] == "`":
                    i += 1
                    break
                if src[i] == "$" and i + 1 < n and src[i + 1] == "{":
                    j = i + 2
                    depth = 1
                    while j < n and depth:
                        if src[j] == "{":
                            depth += 1
                        elif src[j] == "}":
                            depth -= 1
                        elif src[j] in "'\"`":
                            inner = src[j]
                            j += 1
                            while j < n:
                                if src[j] == "\\":
                                    j += 2
                                    continue
                                if src[j] == inner:
                                    break
                                j += 1
                        elif src[j : j + 2] == "//":
                            end = src.find("\n", j)
                            end = n if end == -1 else end
                            out.append((j, end, src[j:end], True))
                            j = end
                            continue
                        elif src[j : j + 2] == "/*":
                            end = src.find("*/", j + 2)
                            end = n if end == -1 else end + 2
                            out.append((j, end, src[j:end], False))
                            j = end
                            continue
                        j += 1
                    i = j
                    continue
                i += 1
            prev = "string"
            continue
        if char == "/" and i + 1 < n:
            nxt = src[i + 1]
            if nxt == "/":
                end = src.find("\n", i)
                end = n if end == -1 else end
                out.append((i, end, src[i:end].rstrip(), True))
                i = end
                prev = "comment"
                continue
            if nxt == "*":
                end = src.find("*/", i + 2)
                end = n if end == -1 else end + 2
                out.append((i, end, src[i:end], False))
                i = end
                prev = "comment"
                continue
            if prev in {"", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "return", "=>", "+"}:
                j = i + 1
                in_class = False
                closed = False
                while j < n and src[j] != "\n":
                    if src[j] == "\\":
                        j += 2
                        continue
                    if src[j] == "[":
                        in_class = True
                    elif src[j] == "]":
                        in_class = False
                    elif src[j] == "/" and not in_class:
                        closed = True
                        j += 1
                        break
                    j += 1
                if closed:
                    i = j
                    prev = "regex"
                    continue
        if not char.isspace():
            if char.isalnum() or char in "_$":
                word = re.match(r"[\w$]+", src[i:]).group(0)
                prev = word if word == "return" else "word"
                i += len(word)
                continue
            prev = char
        i += 1
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("roots", nargs="+")
    parser.add_argument("--out", default="comments.json")
    args = parser.parse_args()

    comments = []
    for path in files(args.roots):
        src = open(path, encoding="utf-8").read()
        for start, end, text, is_line in scan(src):
            line = src.count("\n", 0, start) + 1
            end_line = src.count("\n", 0, end) + 1
            comments.append(
                {
                    "file": path,
                    "start": line,
                    "end": end_line,
                    "kind": "line" if is_line else "block",
                    "lines": end_line - line + 1,
                    "text": text,
                }
            )

    json.dump(comments, open(args.out, "w"), indent=1)
    print(len(comments), "comments,", sum(c["lines"] for c in comments), "lines")


if __name__ == "__main__":
    main()
