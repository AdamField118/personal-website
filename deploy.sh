#!/bin/sh
# Deploy on the Pi: fetch the latest site and rebuild public/, which nginx serves.
# Run from anywhere:  ~/personal-website/deploy.sh
set -eu
cd "$(dirname "$0")"
git pull --ff-only
python3 build.py
