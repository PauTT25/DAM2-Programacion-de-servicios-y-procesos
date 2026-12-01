# CSV en paralelo

Aplicación web para analizar archivos CSV usando **Web Workers**. La página reparte las filas entre varios workers, que calculan estadísticas de forma independiente. El hilo principal coordina las tareas y reúne los resultados.

## Requisitos

- Un navegador moderno con soporte para Web Workers.
- Python 3 (solo para servir los archivos localmente; no requiere paquetes adicionales).

## Ejecutar

Abre PowerShell en esta carpeta y ejecuta uno de estos comandos:

```powershell
py -m http.server 8000
# Si "py" no está disponible:
python -m http.server 8000
```

Después abre `http://localhost:8000` en el navegador. Es necesario usar un servidor local porque algunos navegadores restringen Web Workers al abrir archivos directamente con `file://`. Para detener el servidor, vuelve a PowerShell y pulsa `Ctrl+C`.

## Uso

1. Selecciona un archivo CSV, por ejemplo `ejemplo.csv`, `ventas.csv` o `sensores.csv`.
2. Elige el separador o deja la detección automática.
3. Selecciona cuántos workers usar. La cantidad disponible se limita a los núcleos lógicos que informa el navegador y a ocho workers. Si el CSV tiene menos filas que workers seleccionados, solo se crean tantos workers como filas.
4. Pulsa **Analizar CSV**.

La aplicación detecta columnas numéricas y muestra mínimo, máximo y media. Para columnas de texto muestra cuántos valores distintos hay y hasta cinco de los más frecuentes. Acepta separadores coma, punto y coma o tabulador, y campos entre comillas que contengan separadores o saltos de línea. Los datos se procesan en el navegador; no se envían a un servidor.

## Cómo funciona

1. **Lectura y preparación (`app.js`):** el hilo principal lee el archivo, detecta o aplica el separador elegido y convierte el CSV en cabeceras y filas. Si encuentra comillas sin cerrar, muestra un error.
2. **Reparto del trabajo:** según el número de workers elegido, divide las filas en fragmentos equilibrados. Por ejemplo, con 100 filas y 4 workers, cada uno recibe 25.
3. **Cálculo paralelo (`csv-worker.js`):** cada worker recorre su fragmento. Cuenta valores, calcula suma, mínimo y máximo para valores numéricos, y cuenta las frecuencias para poder encontrar los valores de texto más comunes. Cada worker trabaja fuera del hilo principal, así que su cálculo no ocupa el hilo que actualiza la página.
4. **Comunicación y progreso:** la página envía datos a los workers con `postMessage`. Estos pueden enviar mensajes de progreso y, al terminar, devuelven sus resultados parciales.
5. **Combinación y presentación (`app.js`):** el hilo principal suma los contadores, combina los resultados parciales y presenta las estadísticas. La media se calcula como suma total dividida por cantidad de valores numéricos.

El análisis de las filas se distribuye entre workers, pero la lectura y el análisis sintáctico inicial del CSV se hacen en el hilo principal. La medición de tiempo incluye la lectura, la preparación, el cálculo y la combinación.

## Relación con programación paralela

- **Maestro:** el hilo principal valida y prepara el CSV, divide las filas, inicia los workers, recibe sus mensajes y combina las respuestas.
- **Trabajadores:** los Web Workers procesan partes distintas de los datos de forma independiente. Al ejecutarse en hilos separados, el navegador puede repartirlos entre los núcleos disponibles.
- **Sin memoria compartida:** los datos y resultados se intercambian mediante mensajes `postMessage`; cada worker devuelve un agregado parcial y no modifica la interfaz.
- **Medición:** se puede ejecutar el mismo archivo con un worker y con varios. Los resultados deben ser iguales; el tiempo puede variar por el tamaño del CSV, los recursos de la máquina virtual y el coste de repartir y combinar el trabajo. Para archivos pequeños, usar más workers no necesariamente será más rápido.

## Comprobación rápida

Usa `ejemplo.csv` con separador automático. Deben aparecer 10 filas, la columna `unidades` debe tener mínimo 1, máximo 8 y media 4,2, y `producto` debe mostrar `Ratón` y `Teclado` entre los valores más frecuentes. Repite con distintos números de workers y compara que las estadísticas no cambien.

## Otros archivos de ejemplo

- **`ventas.csv`:** 12 ventas, separadas por comas. Compara los productos y canales más frecuentes y las estadísticas de unidades y precio.
- **`sensores.csv`:** 18 lecturas de sensores, separadas por punto y coma. Muestra temperaturas, humedad y estados de alerta; sirve para comprobar que la detección automática también reconoce este separador.

Prueba los tres archivos usando la detección automática y después seleccionando el separador manualmente. Las columnas de fechas y categorías se mostrarán como texto; las columnas con valores numéricos, como números.
