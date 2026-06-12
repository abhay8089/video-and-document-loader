#!/bin/bash
cd /home/admin1/fcc/nvidia-nim
uv run uvicorn portal.portal:create_app --factory --host 0.0.0.0 --port 8080
