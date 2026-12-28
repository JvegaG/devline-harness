# Seguridad: lo que se revisa siempre

Lee el cambio como quien quiere abusar de él. Primero di qué toca (entradas de fuera, permisos, datos, red, archivos, procesos, dependencias, modelos) y después recorre las áreas siguientes. Sigue cada dato no confiable desde donde entra hasta donde se usa: el fallo suele estar en el segundo archivo, no en el del diff.

| Área | Qué buscar |
|---|---|
| `entradas` | Datos de fuera sin validar tipo, tamaño, rango o formato: peticiones, webhooks, archivos, colas, respuestas de terceros |
| `permisos` | Ruta o acción sin autenticar; comprobar que ha entrado, pero no que el recurso es suyo; un rol o un modo que se salta por otra puerta |
| `inyeccion` | SQL, órdenes del sistema, HTML, plantillas, expresiones o rutas construidas pegando texto; deserialización insegura |
| `secretos` | Claves, tokens o contraseñas en código, logs, errores, URLs, tests o commits; comparación o cifrado débiles |
| `datos-privados` | Datos personales, IPs, nombres de máquina o rutas que salen en respuestas, logs, documentos o servicios de terceros |
| `red` | Peticiones a una dirección que controla otro (SSRF, redirecciones, DNS que cambia), TLS desactivado, CORS abierto, puertos expuestos |
| `archivos` | Salir de la carpeta con `..` o enlaces simbólicos, permisos amplios, descargas que se ejecutan o se abren |
| `abuso` | Sin límite de tamaño, ritmo, tiempo o gasto; expresiones regulares lentas; repetir la petición duplica el efecto; dos a la vez rompen la comprobación |
| `dependencias` | Paquete nuevo o cambiado: necesidad, origen, versión fijada, scripts de instalación, avisos conocidos |
| `modelos` | Texto no confiable que llega a un modelo y puede darle órdenes; herramientas con más permiso del necesario; salida del modelo usada sin validar |

Reglas:
- Responde las diez, una fila por área. Si no aplica, `applies: false` y por qué en pocas palabras. «Todo bien» sin decir qué miraste no vale.
- Un fallo explotable es `high` aunque hoy esté apagado o solo lo alcance un usuario con sesión. Una defensa que falta sin camino para explotarla es `medium`.
- Marca esos hallazgos con `"category":"security"`. En `evidence` van la entrada del atacante, el recorrido y lo que consigue.
- Nunca copies un secreto real en el informe: `archivo:línea` y qué tipo de secreto es.
- Si el cambio quita o debilita una defensa que existía, es un hallazgo aunque el PR no lo mencione.
