# Aventureros del bosque

Juego multijugador cooperativo para practicar comunicación cliente-servidor mediante sockets WebSocket y `asyncio`.

## Instalar y ejecutar en Windows

Instala Python 3 y, desde PowerShell o CMD, ejecuta:

```powershell
py -m pip install websockets
```

Si Windows no reconoce `py` pero sí `python`, usa `python -m pip install websockets` en su lugar. También puedes iniciar `iniciar_juego.bat` con doble clic: busca `py` o `python`, comprueba la dependencia, arranca el servidor y abre el navegador. Si lo haces desde la terminal, ejecuta `py servidor.py` (o `python servidor.py` si ese es el comando disponible).
El programa sirve la página web y el WebSocket desde el mismo proceso. Abre `http://localhost:8000` y pulsa **Entrar al mundo**. Para jugar en la misma red, otros dispositivos deben abrir `http://IP_DEL_SERVIDOR:8000`. Permite los puertos TCP 8000 y 8765 en el firewall si es necesario. Deja abierta la terminal mientras jugáis.

## Funciones

- Selección antes de jugar entre tres mapas: Bosque Esmeralda, Desierto Dorado y Cumbres Heladas. Cada mapa tiene su propio espacio multijugador y chat.
- Movimiento multijugador en tiempo real con teclado o controles táctiles; el servidor comprueba los obstáculos. La barra espaciadora hace un dash hacia delante, con 3 segundos de espera entre usos, y rompe los árboles, cactus y rocas interiores que encuentra.
- Cada jugador tiene sus propias ocho reliquias y un cronómetro; termina la partida al reunirlas todas.
- A partir del segundo 12, las reliquias se desplazan por el mapa cada cierto tiempo.
- Récord personal con los cinco mejores tiempos, guardados en el navegador para cada nombre de jugador.
- Chat compartido con límite de longitud y control básico de frecuencia.
- Diseño adaptable a móvil y controles táctiles.

## Comunicación

El servidor HTTP escucha en el puerto `8000` y el WebSocket en `8765`. El cliente envía primero `join` con el `map_id` seleccionado y después mensajes JSON `name`, `move`, `dash`, `chat` y `restart`; el servidor responde con `welcome` y difunde el estado (`state`) y los mensajes (`chat`) a los jugadores de ese mapa. La posición, el cronómetro y las reliquias de cada partida se validan en el servidor. Los récords personales se guardan en el almacenamiento local del navegador.

Para publicar detrás de HTTPS, configura un proxy inverso con WebSocket seguro (`wss://`) y adapta el host/puerto de conexión del cliente.

## Alcance

Es una práctica educativa: no incluye persistencia, salas privadas ni protección antitrampas completa. El mundo y las puntuaciones se reinician al parar el servidor.
