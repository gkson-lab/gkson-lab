# web-llm

`web-llm.js` is WebLLM 0.2.89 by the MLC team (https://github.com/mlc-ai/web-llm), Apache License 2.0 (see `LICENSE`),
repackaged unchanged as a plain script (esbuild, iife, global `webllm`) so it also loads when the page is opened from disk.

it bundles: @mlc-ai/web-runtime (Apache-2.0), @mlc-ai/web-tokenizers (Apache-2.0), @mlc-ai/web-xgrammar (Apache-2.0)
and loglevel (MIT).

model weights are not part of this repository. the first time a built-in model is used, the browser downloads its weights
from huggingface.co/mlc-ai and its compiled code from raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs, and caches
them. each model has its own license on its hugging face page.
