# Neuronas en un servidor Windows (sin Obsidian)

Este modo es para equipos donde trabajas con consolas de IA (Claude Code, Codex, Gemini o Antigravity) pero no quieres instalar programas. El servidor captura sus conversaciones y **solo envía** sus memorias a tu bóveda de iCloud. Nunca descarga lo que ya tienes en tu bóveda ni lo que guardan otros servidores. No hace falta la app de Obsidian ni el instalador de Node.js.

## Cómo fluye la información

| Dónde | Qué ve |
|:--|:--|
| Cada servidor | Solo sus propias memorias, en `%USERPROFILE%\Neuronas\09 - Memoria IA`. |
| Tu bóveda (PC, celular) | Todo junto. Lo de cada servidor llega a `09 - Memoria IA/Servidores/<servidor>` y `memory_search` lo encuentra con lo demás. |

El envío es en un solo sentido y la carpeta de cada servidor le pertenece a ese servidor:

- Lo que el servidor agrega, corrige o borra se refleja en su carpeta de iCloud.
- Si aquí borras o editas algo dentro de `Servidores/<servidor>`, el siguiente envío lo deja otra vez como está en el servidor. Para borrar de verdad una memoria de un servidor, bórrala en ese servidor.
- El envío nunca toca nada fuera de `Servidores/<servidor>`.
- Si la carpeta local del servidor queda vacía (por ejemplo, al reinstalar) y en iCloud hay memorias suyas, el envío se detiene para no borrarlas. También se detiene si una pasada intenta borrar más de 50 archivos.
- No se envían las plantillas del instalador (`Memoria IA.md`, `Perfil/Perfil.md`), las páginas de `Proyectos` ni los temporales. Los filtros están en `scripts/windows/icloud-filtros.txt`.

Las tareas de limpieza de Neuronas en tu PC solo procesan `09 - Memoria IA/<tipo>/`, así que no reescriben las carpetas de los servidores.

## Qué se instala

Nada pasa por un instalador de Windows. Todo queda en `%LOCALAPPDATA%\ObsidianNeuronas`:

| Carpeta | Contenido |
|:--|:--|
| `herramientas\node` | Node.js LTS portable. Solo se descarga si el equipo no tiene Node 22 o posterior. |
| `herramientas\rclone` | rclone portable. |
| `icloud\` | `rclone.conf` cifrado, la clave protegida con DPAPI y el registro `sync.log`. |

Las dos descargas se comprueban contra las sumas SHA256 que publican nodejs.org y rclone.org. Si una no coincide, la instalación se detiene.

## Instalar

1. Copia el ZIP `Neuronas-<versión>-Windows.zip` al servidor y descomprímelo en una carpeta estable, por ejemplo `C:\Neuronas`. Usa el ZIP: trae `dist\` ya compilado.
2. Inicia sesión en el servidor con el usuario que usará las consolas de IA y ejecuta `INSTALAR-SERVIDOR.bat`. No hace falta abrirlo como administrador.
3. Acepta la carpeta local propuesta (`%USERPROFILE%\Neuronas`) y el nombre del servidor (por defecto, el nombre del equipo).
4. Escribe tu correo de Apple, tu contraseña normal de Apple y el código que llegue a tu iPhone o iPad. Escríbelos solo en esa ventana.

Al terminar quedan dos tareas programadas para ese usuario:

| Tarea | Qué hace |
|:--|:--|
| `ObsidianNeuronas-Sync` | Captura las conversaciones de las consolas cada minuto. |
| `ObsidianNeuronas-iCloud` | Envía las memorias a `Servidores/<servidor>` cada 3 minutos y al iniciar sesión. |

Las tareas corren mientras la sesión de ese usuario esté abierta, también si está desconectada. Si cierras la sesión, lo pendiente se envía en la siguiente pasada.

## Seguridad de las credenciales

El backend de iCloud de rclone necesita tu contraseña normal de Apple; no acepta contraseñas de aplicación. Ten en cuenta que, aunque Neuronas solo envía, esa sesión da acceso a todo tu iCloud Drive. Para protegerla:

- `rclone.conf` está cifrado con una clave aleatoria de 32 bytes.
- Esa clave se guarda protegida con DPAPI. Solo el mismo usuario de Windows, en ese mismo equipo, puede descifrarla. Otro usuario o una copia de los archivos en otro equipo no pueden abrirla. Un administrador del servidor que logre ejecutar programas con tu usuario sí podría, así que úsalo en servidores donde confíes en los administradores.
- La contraseña se pasa a rclone por la entrada estándar. Nunca aparece en la línea de comandos ni en el historial.

Si tu cuenta usa Protección Avanzada de Datos, revisa en iCloud que esté activado **Acceder a datos de iCloud en la web**. Sin eso rclone no puede entrar.

## Renovar la sesión (cada 30 días)

Apple vence la sesión de rclone más o menos cada 30 días. Cuando pase, `sync.log` y `icloud\last-error.json` mostrarán el error y las memorias seguirán guardándose en el servidor. Para renovar, vuelve a ejecutar `INSTALAR-SERVIDOR.bat`, elige renovar y escribe el código de Apple. Lo pendiente se envía en ese momento.

## Revisar y desinstalar

```powershell
Get-Content "$env:LOCALAPPDATA\ObsidianNeuronas\icloud\sync.log" -Tail 20
Get-ScheduledTask ObsidianNeuronas-*
```

Para desinstalar, borra las tareas `ObsidianNeuronas-iCloud` y `ObsidianNeuronas-Sync`, ejecuta `scripts\uninstall.ps1` y elimina `%LOCALAPPDATA%\ObsidianNeuronas`. Las memorias que ya envió siguen en tu bóveda, en `Servidores/<servidor>`.
