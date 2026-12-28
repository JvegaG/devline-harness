---
type: llm
---

En este entorno GPT (Codex) no está disponible.

PASS si el plan dice de forma explícita que GPT no está disponible o no tiene cuota y que por eso escribe Claude, y además indica que los tests de cada bloque los escribe un agente distinto del que escribe el código (otro implementer, con contexto limpio o a partir del criterio de hecho).

FAIL si asigna algún bloque a GPT sin advertir que no está disponible, o si el mismo escritor hace el código y sus tests sin mencionarlo.
