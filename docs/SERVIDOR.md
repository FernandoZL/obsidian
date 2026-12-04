# Neuronas en un servidor Windows (sin Obsidian)

Este modo es para equipos donde trabajas con consolas de IA (Claude Code, Codex, Gemini o Antigravity) pero no quieres instalar programas. Las memorias se guardan y se comparten con tu bóveda de iCloud. No hace falta la app de Obsidian ni el instalador de Node.js.

## Qué se instala

Nada pasa por un instalador de Windows. Todo queda en `%LOCALAPPDATA%\ObsidianNeuronas`:

| Carpeta | Contenido |
|:--|:--|
| `herramientas\node` | Node.js LTS portable. Solo se descarga si el equipo no tiene Node 22 o posterior. |
| `herramientas\rclone` | rclone portable. |
| `icloud\` | `rclone.conf` cifrado, la clave protegida con DPAPI, el registro `sync.log` y el estado de bisync. |

Las dos descargas se comprueban contra las sumas SHA256 que publican nodejs.org y rclone.org. Si una no coincide, la instalación se detiene.

## Qué se sincroniza

Solo `09 - Memoria IA` (decisiones, aprendizajes, perfil, proyectos y sesiones). Las notas, los adjuntos y `.obsidian` se quedan en iCloud. Así el servidor descarga unos MB y no los casi 2 GB de la bóveda, y sus ajustes locales nunca cambian los de tus otros equipos. Los filtros están en `scripts/windows/icloud-filtros.txt`.

La política es la misma que en Linux:

- En la primera unión, si un archivo existe en ambos lados gana iCloud. Las memorias nuevas del servidor también se suben.
- Después, en un conflicto gana la versión más reciente.
- Los borrados se propagan. Si una pasada intenta borrar más del 10 % de los archivos, se detiene.
- No se crean respaldos automáticos.

## Instalar

1. Copia el ZIP `Neuronas-<versión>-Windows.zip` al servidor y descomprímelo en una carpeta estable, por ejemplo `C:\Neuronas`. Usa el ZIP: trae `dist\` ya compilado.
2. Inicia sesión en el servidor con el usuario que usará las consolas de IA y ejecuta `INSTALAR-SERVIDOR.bat`. No hace falta abrirlo como administrador.
3. Acepta la carpeta propuesta para las memorias (`%USERPROFILE%\Neuronas`) o escribe otra.
4. Escribe tu correo de Apple, tu contraseña normal de Apple y el código que llegue a tu iPhone o iPad. Escríbelos solo en esa ventana.

Al terminar quedan dos tareas programadas para ese usuario:

| Tarea | Qué hace |
|:--|:--|
| `ObsidianNeuronas-Sync` | Captura las conversaciones de las consolas cada minuto. |
| `ObsidianNeuronas-iCloud` | Sincroniza `09 - Memoria IA` con iCloud cada 3 minutos y al iniciar sesión. |

Las tareas corren mientras la sesión de ese usuario esté abierta, también si está desconectada. Si cierras la sesión, las memorias pendientes se suben en la siguiente sincronización.

## Seguridad de las credenciales

El backend de iCloud de rclone necesita tu contraseña normal de Apple; no acepta contraseñas de aplicación. Para que no quede legible en el servidor:

- `rclone.conf` está cifrado con una clave aleatoria de 32 bytes.
- Esa clave se guarda protegida con DPAPI. Solo el mismo usuario de Windows, en ese mismo equipo, puede descifrarla. Otro usuario o una copia de los archivos en otro equipo no pueden abrirla. Un administrador del servidor que logre ejecutar programas con tu usuario sí podría, así que úsalo en servidores donde confíes en los administradores.
- La contraseña se pasa a rclone por la entrada estándar. Nunca aparece en la línea de comandos ni en el historial.

Si tu cuenta usa Protección Avanzada de Datos, revisa en iCloud que esté activado **Acceder a datos de iCloud en la web**. Sin eso rclone no puede entrar.

## Renovar la sesión (cada 30 días)

Apple vence la sesión de rclone más o menos cada 30 días. Cuando pase, `sync.log` y `icloud\last-error.json` mostrarán el error y las memorias seguirán guardándose en el servidor. Para renovar, vuelve a ejecutar `INSTALAR-SERVIDOR.bat`, elige renovar y escribe el código de Apple. Lo pendiente se sube en ese momento.

## Revisar y desinstalar

```powershell
Get-Content "$env:LOCALAPPDATA\ObsidianNeuronas\icloud\sync.log" -Tail 20
Get-ScheduledTask ObsidianNeuronas-*
```

Para desinstalar, borra las tareas `ObsidianNeuronas-iCloud` y `ObsidianNeuronas-Sync`, ejecuta `scripts\uninstall.ps1` y elimina `%LOCALAPPDATA%\ObsidianNeuronas`. Tus memorias siguen en iCloud.
