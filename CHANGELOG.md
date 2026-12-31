# SON-R · registro de versiones

## v0.5 / Suite v1.2 (2026-12-31)
- Monitor de acoples potenciales en vivo: AudioWorklet, FFT Hann 8192, seguimiento de frecuencia, contraste espectral, persistencia, crecimiento y relaciones armónicas.
- Marcadores en RTA/FFT, selección táctil de frecuencia, y trazos históricos en espectrograma. Sensibilidad rápida, equilibrada o selectiva.
- El micrófono no se monitoriza por los altavoces; salida del worklet en silencio con ganancia cero adicional. El RTA continúa si AudioWorklet no está disponible.
- Caché offline y recursos para el target nativo actualizados. Detección orientativa: tonos musicales sostenidos también pueden generar alertas. Pendiente prueba física en Safari y en un PA.

## v0.4 / Suite v1.1 (2026-12-26, experimental)
- Medición LiDAR integrada en Sonido → Delay; usa el módulo nativo ARKit para completar las dos distancias de la calculadora existente.
- Proyecto iOS nativo de la misma suite con recursos web incluidos; Safari y equipos no compatibles conservan entrada manual.
- No se ha compilado ni probado aún en un iPhone físico; revisar permisos, audio y guardado antes de usar en eventos.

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


## Suite 1.3 / Sonido 0.6 — Acoustic Lab
- Nuevo acceso desde Sonido, caché PWA actualizada. No requiere interfaz para medir con ruido rosa externo o barrido reproducido por la PA.
- Perfil genérico iPhone experimental opcional (sin compensación por defecto), importación Hz/dB, diagnóstico de ruta y procesamiento, compensación independiente para las gráficas previas.
- Barrido de referencia WAV, sincronización por marcas, captura AudioWorklet y deconvolución en Worker; impulso, fase relativa y RT60 orientativo cuando los datos lo permiten.
- Fondo, promedio espacial, curvas objetivo personalizables, antes/después, filtros PEQ conservadores, exportación CSV y comparación A/B/A+B. Sin ajustes automáticos en la mesa o procesador.
- Mantiene acoples en vivo, delay/LiDAR, SPL y DrumTune. Pendiente validación acústica física del micrófono interno y Safari real.

## Suite 1.4 / Sonido 0.7 — Estación compacta
- Una única página de audio con navegación persistente: En vivo, Ajustar PA, Alinear y Sesiones. Los ajustes avanzados se despliegan bajo demanda.
- Flujo Medir / resultados / verificar, con captura de micrófono compartida entre RTA y laboratorio y compensación común. Se bloquea el cambio de área mientras hay una medición en curso.
- Biblioteca de sesiones por recinto/proyecto: archivar, restaurar, exportar y eliminar explícitamente. Migración de los puntos anteriores; almacenamiento transaccional para no vaciar la sesión si falla la cuota.
- RTA guardado y System Tuning clásico permanecen accesibles desde Sesiones; el enlace anterior Acoustic Lab redirige al ajuste. Caché PWA actualizada.
- Pruebas DSP existentes y pruebas de arnés DOM/AudioWorklet de navegación, archivo, migración y captura compartida. Pendiente validación de apariencia y captura física en Safari.
