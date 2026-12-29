# Fuentes

[English](../en/sources.md) · [Volver al README](../../README.es.md)

Qué leímos, qué tomamos y qué hacemos distinto. Se releyó cada página en diciembre de 2026 para comprobar lo que se dice aquí. Las cifras que una empresa da sobre sí misma son suyas y nadie más las ha confirmado.

## Las tres que más cambiaron el harness

### Unhobbling agent harnesses

Lance Martin, 2026. [claude.dev](https://claude.dev/blog/unhobbling-agent-harnesses/)

- **Dice:** la estructura que ayudaba a modelos antiguos acaba siendo un lastre para los nuevos. En su prueba, un revisor que comprobaba cada llamada a una herramienta subió el coste un 89 % sin acertar más; la delegación obligatoria, un 55 %; los rituales de verificación, un 23 %, y «ten mucho cuidado», un 11 %.
- **Tomamos:** la versión 3. Una comprobación sobre el trabajo terminado, fallos concretos de vuelta y un límite de reintentos.
- **Distinto:** su prueba es un servicio de soporte, no código. Mantenemos una revisión en cada pull request y las pruebas escritas por otro autor.

### Rethinking Claude Code best practices

Lydia Hallie, 2026. [claude.dev](https://claude.dev/blog/rethinking-claude-code-best-practices/)

- **Dice:** lo importante ha pasado de cómo escribes la petición a cómo preparas los permisos, el aislamiento y las comprobaciones automáticas. Quitar instrucciones en mayúsculas, escribir antes las pruebas de aceptación y proteger las comprobaciones.
- **Tomamos:** reglas con su motivo en vez de mayúsculas, las pruebas de aceptación escritas antes y bloqueadas, un hook que no deja a Claude terminar sin comprobar, y reglas opcionales contra lo que no se puede deshacer.
- **Distinto:** su hook ejecuta todas las comprobaciones cada vez que Claude para; el nuestro solo mira si el código actual ya las pasó, así que es inmediato. No usamos sesiones en la nube, porque esto tiene que funcionar en la máquina de cualquiera.

### How the Claude Code team does code review

Addy Osmani, Morgan Westlee Lunt y Qing Wang, 2026. [claude.dev](https://claude.dev/blog/solving-code-review-at-anthropic)

- **Dice:** el revisor mira el cambio con un contexto nuevo, un segundo grupo vota cada hallazgo y los comentarios de estilo se descartan. Los fallos que ya estaban se marcan como tales. Un `REVIEW.md` dice qué importa. Según sus propias cifras, entre junio y septiembre mergearon más del doble de pull requests y la parte que se revirtió bajó más de un 40 %.
- **Tomamos:** un límite para los comentarios de gusto, una lista aparte para lo que ya estaba y `REVIEW.md`.
- **Distinto:** ellos dejan pasar los cambios de poco riesgo sin una persona; nosotros no, porque nuestros revisores aún no tienen un nivel medido. Tampoco votamos cada hallazgo: un segundo grupo cuesta más de lo que puede pagar el proyecto de una persona, así que pedimos una prueba que demuestre el fallo.

## De Anthropic

| Fuente | Qué dice | Qué hacemos con ello |
|---|---|---|
| [Harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps), 2026 | Un planificador, un generador y un evaluador aparte. Los agentes son demasiado amables con su trabajo. En un ejemplo costó 200 USD frente a 9 de un solo agente | Quien escribe y quien revisa son siempre distintos. El evaluador solo entra al final por ese coste |
| [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents), 2025 | Una lista de funciones en JSON, porque el modelo la pisa menos que en Markdown. Probar en un navegador ayuda mucho | El estado se guarda en JSON, y los proyectos web se comprueban en un navegador |
| [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system), 2025 | Varios agentes gastan unas 15 veces más tokens que un chat. Cada uno necesita un objetivo, un formato, herramientas y límites | Pocos agentes, con bloques coherentes y encargos completos |
| [Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents), 2026 | Empezar con 20–50 tareas de fallos reales y comparar a los jueces con personas | Casos de prueba para `/forge` y `/land`. Solo tenemos 6 |
| [Measuring AI agent autonomy in practice](https://www.anthropic.com/research/measuring-agent-autonomy), 2026 | Con experiencia, la gente aprueba más en automático y también interrumpe más. Aprobar cada acción añade fricción sin una seguridad clara | Apruebas el plan y el merge, no cada paso |
| [Trustworthy agents in practice](https://www.anthropic.com/research/trustworthy-agents), 2026 | Planificar antes lleva la supervisión del paso a la estrategia | El plan es la primera puerta |
| [Building effective agents](https://www.anthropic.com/research/building-effective-agents), 2024 | Empezar por lo más simple y añadir complejidad solo si hace falta | Cada versión también quita piezas |

## De otros equipos

| Fuente | Qué dice | Qué hacemos con ello |
|---|---|---|
| [Harness engineering](https://openai.com/index/harness-engineering/), OpenAI, 2026 | Unos 1.500 pull requests sin código escrito a mano. Los mensajes de error de sus comprobaciones dicen al agente cómo arreglarlo. Sus puertas de merge ligeras «serían irresponsables» con poco volumen | Nuestros mensajes dicen qué hacer después. Tenemos poco volumen, así que la puerta de merge es estricta |
| [All code is slop (except mine)](https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine), Lauren Tan, 2026 | Cada corrección a un agente se convierte en una comprobación automática. Se revierte cerca del 0,5 % de sus cambios | Las correcciones repetidas van a las «lecciones» del repo. Convertirlas en comprobaciones sigue siendo a mano |
| [Harness engineering: first thoughts](https://www.martinfowler.com/articles/exploring-gen-ai/harness-engineering-memo.html), Birgitta Böckeler, 2026 | Un harness mezcla reglas fijas y agentes. El artículo de OpenAI dice poco de comprobar qué hace el programa | La aceptación comprueba el comportamiento, no solo la calidad del código |
| [AI is approving our pull requests](https://intercom.com/blog/ai-is-approving-our-pull-requests-heres-how-we-made-it-safe), Intercom, 2026 | Más del 19 % de sus cambios se aprueba sin una persona, tras una prueba controlada, y nunca los grandes | Un límite de tamaño. Nosotros no aprobamos ninguno |
| [When should AI be allowed to approve a pull request?](https://rootly.com/blog/when-should-ai-be-allowed-to-approve-a-pull-request), Rootly, 2026 | Una propuesta, aún sin probar: solo riesgo bajo, la nota más alta y ninguna ruta sensible. El autor no puede aprobar | Las mismas condiciones están en nuestros niveles, y solo informan |
| [LLM judge calibration](https://mlflow.org/articles/llm-judge-calibration/), MLflow, 2026 | Medir primero cuánto coinciden las personas entre sí, y usar la kappa de Cohen | Comparamos al juez contigo, con un porcentaje simple en vez de kappa |
| [Lessons from building static analysis tools](https://research.google/pubs/lessons-from-building-static-analysis-tools-at-google/), Google, 2018 | Un aviso al que nadie hace caso es un «falso positivo efectivo». Los avisos en la revisión deben quedar por debajo del 10 % | Medimos lo que se atendió, pero la precisión sale de tus etiquetas |
| [State of mutation testing](https://research.google/pubs/state-of-mutation-testing-at-google/), Google, 2018 | Romper solo líneas del cambio, una rotura por línea como máximo, y enseñarlo durante la revisión | `bite.mjs` hace lo mismo con hasta 8 roturas |
| [Software factories, light and dark](https://addyosmani.com/blog/software-factories/) y [Human judgment relocates](https://www.oreilly.com/radar/human-judgment-doesnt-leave-the-software-factory-it-relocates/), Addy Osmani, 2026 | Una factory son muchos bucles con harness, alimentados por una cola de trabajo. El criterio humano se mueve a otros sitios | Somos una «ligera»: un bucle y una puerta, sin cola |

## Estudios

| Estudio | Qué encontró | Qué hacemos con ello |
|---|---|---|
| [Judging LLM-as-a-Judge](https://arxiv.org/abs/2306.05685), 2023 | Los jueces prefieren una posición y las respuestas largas. Preguntar dos veces con el orden cambiado ayuda. No pudo determinar si prefieren sus propias respuestas | El juez de `/polish` compara en los dos órdenes |
| [LLM evaluators recognize and favor their own generations](https://arxiv.org/abs/2404.13076), 2024 | Cuanto mejor reconoce un modelo su propio texto, más lo prefiere | El revisor es de otra familia |
| [Who judges matters](https://arxiv.org/abs/2609.17857), 2026 | Los jueces prefieren las respuestas de su familia entre 3 y 8 puntos. No trata de código | Lo mismo, y el veredicto dice cuándo no se pudo |
| [Cross-Context Review](https://arxiv.org/abs/2603.12123), 2026 | Revisar desde cero fue mejor que revisar dos veces en la misma conversación, pero no claramente mejor que una. Pequeño, 30 piezas, y de un solo autor | Todos los revisores empiezan de cero, y [decimos qué no resuelve eso](land.md#todos-los-revisores-empiezan-de-cero) |
| [When does a second model help?](https://arxiv.org/abs/2610.01471), 2026 | Un modelo potente de otra empresa no sacó una nota claramente mejor, pero encontró errores en parte distintos. Del mismo autor, también con 30 piezas | Otra familia cuando la hay, sin prometer que sea mejor |
| [Comparing developer and LLM biases in code evaluation](https://arxiv.org/abs/2603.24586), 2026 | Los mejores jueces automáticos lo hacen un 12–23 % peor que las personas | Un juez cuenta solo cuando coincide contigo |
| [Human-in-the-loop patch evaluation](https://arxiv.org/abs/2511.10865), 2025 | Una rúbrica común acerca el juez a las personas: kappa 0,75 donde las personas coincidían entre sí, 0,57 en todos los casos | Una sola rúbrica para el juez, el revisor y tú |
| [BitsAI-CR](https://arxiv.org/abs/2501.15134), 2025 | En ByteDance, un segundo paso que filtra avisos llega al 75 % de precisión | Los hallazgos serios necesitan evidencia y un testigo |
| [Does AI code review lead to code changes?](https://arxiv.org/abs/2508.18771), 2025 | Según la herramienta, entre el 1 % y el 19 % de sus comentarios llevó a cambios, frente al 60 % de las personas | Menos hallazgos y mejor demostrados |
| [Human-AI synergy in agentic code review](https://arxiv.org/abs/2603.15911), 2026 | Las sugerencias de agentes se adoptan menos que las de personas, y más de la mitad de las rechazadas eran erróneas o se resolvieron de otra forma | Decide una persona |
| [CodeReviewBench](https://arxiv.org/abs/2611.26942), 2026 | Un comentario es útil si el desarrollador actúa | Lo usamos como señal, no como precisión: aquí es el propio harness quien pide los arreglos |
| [SWE-PRBench](https://arxiv.org/abs/2603.26130), 2026 | Los modelos encuentran entre el 15 % y el 31 % de lo que señalaron las personas, y empeoran con más contexto | Encargos cortos, y medimos lo que se escapa |
| [CR-Bench](https://arxiv.org/abs/2603.11078), 2026 | Buscar todos los fallos trae mucho ruido | Los hallazgos leves no bloquean |
| [SWE-Mutation](https://arxiv.org/abs/2605.22175), 2026 | Las pruebas que escriben los modelos no notan muchos de los fallos puestos a propósito | Se rompen líneas para comprobar las pruebas |
| [WitnessGym](https://arxiv.org/abs/2609.36635), 2026 | Escribir una prueba que demuestre un fallo sigue siendo difícil para los agentes | Un testigo siempre se ejecuta antes de contar |
| [Wilson](https://doi.org/10.1080/01621459.1927.10502953), 1927 | Cómo estimar una proporción con pocos casos | El nivel de cada revisor ([explicado](medir-la-confianza.md)) |

## Documentación de los programas

- Claude Code: [code.claude.com/docs](https://code.claude.com/docs)
- Gemini CLI, sin interacción: [geminicli.com](https://geminicli.com/docs/cli/headless/)
- Grok Build, sin interacción: [docs.grok.com](https://docs.grok.com/build/cli/headless-scripting)
