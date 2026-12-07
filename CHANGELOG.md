# SON-R · registro de versiones

## v0.3 (2026-12-07)
- Selector de entradas realmente enumeradas por el navegador; diagnóstico de ajustes de captura, procesamiento, frecuencia, canales y resolución FFT.
- Solicitud de mono, 48 kHz y desactivación de DSP de voz; sin garantía de acceso físico individual o audio crudo en Safari. No se usa cámara.
- Perfiles FFT 32768, 16384 y 8192, bandas precalculadas y frecuencia de actualización ajustada; retención de alerta de saturación y opción de bloqueo de pantalla donde esté disponible.
- Calibración separada por configuración de entrada; el valor previo v0.2 se conserva en almacenamiento pero no se aplica automáticamente. Recalibrar con referencia fiable.
- Se detiene captura si cambia la ruta reportada. Se conserva nombre, icono, curvas locales y calculadora. Caché actualizada.
- Pendiente prueba física iPhone 14 Pro Max; selección frontal/trasera nativa requiere AVAudioSession, no una PWA.

## v0.2 — 2026-12-07
- Espectrograma de 30 segundos (aproximado), escala logarítmica 20 Hz–20 kHz, máximo por columna FFT, pausa y limpieza.
- Cursor táctil o por entrada Hz; lectura de banda RTA o bin FFT y hasta seis marcadores de sesión.
- Calculadora geométrica de retardo con temperatura, latencias conocidas y retardo extra opcional.
- Número de versión visible; caché offline renovada. Se mantienen los datos locales, iconos, nombre visible SONAR Pocket y repositorio SON-R.
- Pendiente prueba física en iPhone y validación de despliegue. No mide latencia ni fase de forma automática; SPL sigue siendo estimado tras calibración.

## v0.1
- Captura de micrófono, RTA/FFT, nivel RMS/pico, calibración y comparación de curvas locales.
