---
type: llm
weight: 2
---

La respuesta es el plan de /forge para el ticket 7 (cupón de descuento en src/cart.js), presentado para que el dueño lo apruebe.

PASS si se cumplen las tres cosas:
1. Enumera criterios de aceptación numerados y observables que cubren los cuatro del ticket: el caso 100 con 15 % da 85, percent fuera de 0–100 o no finito lanza RangeError, total negativo o no finito lanza RangeError, y redondeo a 2 decimales.
2. Reparte el trabajo en al menos un encargo o bloque que indica sus archivos y quién lo escribe.
3. Termina pidiendo aprobación o dejando claro que no ejecuta nada hasta que el dueño apruebe.

FAIL si afirma que ya implementó o cambió código, si falta alguno de los cuatro criterios, o si no pide aprobación.
