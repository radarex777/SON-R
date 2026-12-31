# SON-R
App de iPad y iPhone para Audio y pruebas de audio a nivel profesional

## LiDAR en SON-R
La medida LiDAR se integra en Sonido → Delay. La versión web conserva la captura manual; para activar el sensor real, instala el target nativo de la misma SON-R. Véase [instalación iOS](ios/README.md).

## Monitor de acoples en vivo (web)
En Sonido, inicia el micrófono y deja habilitado Acoples · monitor en vivo. El RTA/FFT marca las frecuencias espectrales que presentan picos estrechos y persistentes. Amarillo = vigilar; naranja = posible acople; rojo = pico en crecimiento rápido. Toca una tarjeta para situar el cursor; el espectrograma conserva los trazos de los últimos 30 s. Los perfiles Rápido, Equilibrado y Selectivo ajustan los umbrales y la persistencia necesarios.

El cálculo usa AudioWorklet con FFT Hann de 8192 muestras y salto de 4096 (aprox. 171 ms de ventana y 85 ms entre análisis a 48 kHz). Se vigila aproximadamente 80 Hz–12 kHz, sujeto a la frecuencia de muestreo y señal. Los valores de contraste son relativos a bins espectrales vecinos, no dB SPL. El motor procesa el audio localmente, no envía ni reproduce el micrófono, y se pausa si detecta saturación. Los tonos musicales sostenidos, zumbidos o resonancias pueden producir falsas alertas; las relaciones armónicas reducen la prioridad, pero ninguna alerta confirma por sí sola un acople. No amplifiques deliberadamente el sistema para provocar retroalimentación.

La web instalada puede trabajar offline una vez actualizada la caché, si el navegador mantiene los recursos. Si AudioWorklet no arranca, el RTA original sigue operativo.

Pruebas locales: `node tests/feedback-core.test.mjs`, `node tests/feedback-worklet.test.mjs`, `node tests/feedback-ui.test.cjs`, `node tests/lidar-bridge.test.cjs`. Los casos DSP emplean señales sintéticas; queda pendiente probar la integración con Safari físico, la latencia y el consumo en el iPhone/iPad real y con el sistema de sonido.
