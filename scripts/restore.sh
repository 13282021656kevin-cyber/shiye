#!/bin/bash
# One-time restore on a new Ubuntu workstation, never needed at login.
set -euo pipefail
cd "$(dirname "$0")"/..
./shiye init
umask 077
install_dir="$(./shiye paths data)/runtime"
mkdir -p "$install_dir/model"
if [[ ! -d "$install_dir/packages" ]]; then
 /usr/bin/python3 -m pip install --target "$install_dir/packages" --only-binary=:all: onnxruntime==1.22.1 numpy==2.2.6 tokenizers==0.21.4
fi
url=https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781
(
 cd "$install_dir/model"
 test -f bge.onnx || curl -fL --retry 3 "$url/onnx/model_quantized.onnx" -o bge.onnx
 test -f tokenizer.json || curl -fL --retry 3 "$url/tokenizer.json" -o tokenizer.json
 sha256sum -c <<'HASH'
15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc  bge.onnx
48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26  tokenizer.json
HASH
)
unit=$(/usr/bin/python3 -B scripts/service.py)
registered=$(systemctl --user show -p FragmentPath --value knowledge-station.service)
if [[ -n "$registered" && "$(readlink -f "$registered")" != "$unit" ]]; then
 echo "已有其他目录提供 knowledge-station.service，保留现有服务。" >&2
 exit 1
fi
systemctl --user enable --now "$unit"
echo "http://127.0.0.1:8787/"
