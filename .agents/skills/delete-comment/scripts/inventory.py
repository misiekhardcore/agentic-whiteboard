#!/usr/bin/env python3
import json
import re
import sys


def flatten(comment):
    text = comment["text"]
    if comment["kind"] == "line":
        text = re.sub(r"^//+", "", text)
    else:
        text = re.sub(r"^/\*+", "", text)
        text = re.sub(r"\*+/$", "", text)
        text = "\n".join(re.sub(r"^\s*\*?\s?", "", line) for line in text.split("\n"))
    return " ".join(text.split())


def main():
    comments = json.load(open(sys.argv[1]))
    for comment in comments:
        print(f"{comment['file']}:{comment['start']}|{flatten(comment)}")


if __name__ == "__main__":
    main()
