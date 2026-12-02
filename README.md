# Deportes SMP

Calendarios, resultados y clasificaciones de los equipos del SMP (fútbol, fútbol sala, baloncesto y voleibol).

- La web está en `docs/` y se publica con GitHub Pages.
- `scrape.mjs` descarga los datos de EC Madrid (Juegos Deportivos), RFFM, FBM y FMVB y escribe `docs/data.json`.
- La tarea `.github/workflows/update.yml` lo ejecuta varias veces al día. También se puede lanzar a mano desde la pestaña Actions → «Actualizar datos» → Run workflow.

No guarda nombres de jugadores ni de árbitros.
