# SON-R para iPhone y iPad (versión nativa, experimental)

Es la misma SON-R: en Inicio siguen **Sonido** y **Afinar batería**. En Sonido → Delay aparece **Medición con LiDAR**, no una aplicación independiente.

## Instalación personal

1. Clona o descarga el repositorio completo (no solo la carpeta ios).
2. En una Mac con Xcode compatible con la versión instalada de iOS del iPhone, abre `ios/SON-R.xcodeproj`.
3. En el target SON-R → Signing & Capabilities, selecciona tu equipo de desarrollo (tu Apple ID puede servir para uso personal); cambia el identificador de paquete si Xcode indica que está ocupado.
4. Conecta el iPhone, habilita el modo desarrollador si se solicita, selecciona el equipo físico y pulsa Run. El mínimo definido es iOS 16; para iOS más reciente se requiere una versión de Xcode compatible.
5. Los recursos web existentes se copian al bundle al compilar. El servidor solo escucha en 127.0.0.1; no requiere conexión a internet. Los permisos de cámara y micrófono se solicitan cuando se usan.

## LiDAR

En Sonido → Delay, pulsa Medir distancias. Quédate en el punto de escucha y apunta al frente acústico de cada una de las dos bocinas. Captura principal y refuerzo, y confirma. Ambas distancias entran a la calculadora existente; temperatura y latencias se conservan. Se filtra por confianza de ARKit, dispersión de píxeles, rango conservador y desplazamiento de cámara entre mediciones. No se guardan imágenes.

Este módulo no mide fase, tiempo de vuelo acústico ni latencia del DSP. La distancia a la superficie visible puede diferir del centro acústico. El rango operativo se limita a 0.25–5 m; usa la entrada manual para distancias mayores. El sensor no se activa en Safari, ni en un equipo sin LiDAR compatible. No se simulan valores.

## Validación pendiente en iPhone físico

- Compilar con Xcode (no disponible en el entorno Linux donde se preparó este cambio).
- Confirmar permisos y captura de micrófono en el contenedor WKWebView, RTA, afinador, guardado, importación/exportación JSON y modo avión.
- Comparar distancias LiDAR contra cinta métrica a 0.5–5 m. Verificar cancelación, rechazo de lecturas de baja confianza y movimiento.
- Probar principal a 4 m y refuerzo a 2 m, 25 °C, latencias iguales: retardo aproximado de 5.77 ms al refuerzo.
- El almacenamiento de la app instalada y el de Safari son independientes. Exportar previamente los perfiles de afinación o mediciones que permitan respaldo; no se migran automáticamente los datos/calibraciones del navegador. La PWA original conserva sus propios datos.
- El icono del contenedor nativo queda pendiente de configurar como catálogo AppIcon. La interfaz web conserva los iconos existentes.
