# Third-party notices

Jev Forest is not affiliated with TypeSafe AI, Vercel, xyflow, shadcn or OpenAI. Jev and TypeSafe names identify the supported provider, not project ownership or endorsement.

Jev Forest is distributed under the [MIT License](LICENSE). Third-party components retain their own copyrights and licenses. See `backend/requirements.lock.txt`, `frontend/package-lock.json`, `desktop/package-lock.json` and `desktop/requirements-build.txt` for dependency versions.

| Dependency | Upstream |
|---|---|
| TypeSafe Python SDK | https://github.com/typesafe-ai/typesafe-sdk-python |
| FastAPI | https://github.com/fastapi/fastapi |
| Pydantic / pydantic-settings | https://github.com/pydantic/pydantic |
| Uvicorn | https://github.com/Kludex/uvicorn |
| Next.js / React | https://github.com/vercel/next.js / https://github.com/facebook/react |
| React Flow | https://github.com/xyflow/xyflow |
| Tailwind CSS | https://github.com/tailwindlabs/tailwindcss |
| shadcn/ui | https://github.com/shadcn-ui/ui |
| Radix UI | https://github.com/radix-ui/primitives |
| Lucide | https://github.com/lucide-icons/lucide |
| Zod | https://github.com/colinhacks/zod |
| Vitest / Playwright / Testing Library | https://vitest.dev / https://playwright.dev / https://testing-library.com |
| Ruff / pytest | https://github.com/astral-sh/ruff / https://github.com/pytest-dev/pytest |
| Electron / Chromium | https://github.com/electron/electron / https://www.chromium.org/ |
| electron-builder | https://github.com/electron-userland/electron-builder |
| PyInstaller | https://github.com/pyinstaller/pyinstaller |
| Pillow (optional icon regeneration) | https://github.com/python-pillow/Pillow |

The desktop package includes Electron and Chromium notices alongside the application. The `resources/licenses` directory contains license texts collected from the installed Python and frontend packages.

`frontend/src/components/ui/button.tsx` adapts the shadcn/ui Button pattern. Its upstream license is included below.

## shadcn/ui — MIT License

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
