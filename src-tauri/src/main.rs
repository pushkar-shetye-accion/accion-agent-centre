//! Native window for Accion Agent Manager.
//!
//! The desk is a Nuxt server (API routes, websockets, and node-pty). This
//! process opens the system webview and, in a packaged build, starts that
//! server with the Node binary shipped beside the app.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::error::Error;
use std::fs;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

const DEV_PORT: u16 = 3030;

struct ServerChild(Mutex<Option<Child>>);

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let port = if cfg!(debug_assertions) {
                wait_for_port(DEV_PORT, Duration::from_secs(90))?;
                DEV_PORT
            } else {
                let port = free_port()?;
                let child = spawn_server(app.handle(), port)?;
                app.manage(ServerChild(Mutex::new(Some(child))));
                wait_for_port(port, Duration::from_secs(40))?;
                port
            };

            let url = format!("http://127.0.0.1:{port}/").parse::<url::Url>()?;
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Accion Agent Manager")
                .inner_size(1280.0, 840.0)
                .min_inner_size(960.0, 640.0)
                .center()
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to start Accion Agent Manager")
        .run(|app, event| {
            if matches!(event, RunEvent::Exit) {
                if let Some(state) = app.try_state::<ServerChild>() {
                    if let Ok(mut guard) = state.0.lock() {
                        if let Some(mut child) = guard.take() {
                            let _ = child.kill();
                            let _ = child.wait();
                        }
                    }
                }
            }
        });
}

fn free_port() -> Result<u16, Box<dyn Error>> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let port = listener.local_addr()?.port();
    drop(listener);
    Ok(port)
}

fn wait_for_port(port: u16, timeout: Duration) -> Result<(), Box<dyn Error>> {
    let addr: SocketAddr = format!("127.0.0.1:{port}").parse()?;
    let started = Instant::now();
    loop {
        if TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok() {
            return Ok(());
        }
        if started.elapsed() > timeout {
            return Err(format!(
                "Accion did not start on port {port}. Log: {}",
                log_path().display()
            )
            .into());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
}

fn log_path() -> PathBuf {
    std::env::temp_dir().join("accion-agent-manager.log")
}

fn spawn_server(app: &tauri::AppHandle, port: u16) -> Result<Child, Box<dyn Error>> {
    let server_dir = app.path().resource_dir()?.join("server");
    let index = server_dir.join("index.mjs");
    if !index.is_file() {
        return Err(format!(
            "Packaged server is missing at {}. Rebuild with bun run desktop:build.",
            index.display()
        )
        .into());
    }
    make_pty_helpers_executable(&server_dir);

    let log = fs::File::create(log_path())?;
    let mut command = Command::new(node_binary()?);
    command
        .arg(&index)
        .current_dir(&server_dir)
        .env("HOST", "127.0.0.1")
        .env("PORT", port.to_string())
        .env("NITRO_HOST", "127.0.0.1")
        .env("NITRO_PORT", port.to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::from(log.try_clone()?))
        .stderr(Stdio::from(log));

    Ok(command.spawn()?)
}

fn node_binary() -> Result<PathBuf, Box<dyn Error>> {
    let exe = std::env::current_exe()?;
    let dir = exe.parent().ok_or("application path has no parent")?;
    let triple = env!("TAURI_ENV_TARGET_TRIPLE");
    // The build sidecar keeps the target triple. The packaged app installs it as `node`.
    let names = if cfg!(windows) {
        vec![format!("node-{triple}.exe"), "node.exe".to_string()]
    } else {
        vec![format!("node-{triple}"), "node".to_string()]
    };
    let mut tried = Vec::new();
    for name in &names {
        let path = dir.join(name);
        if path.is_file() {
            return Ok(path);
        }
        tried.push(path.display().to_string());
    }
    Err(format!("Node sidecar is missing. Looked for {}", tried.join(", ")).into())
}

fn make_pty_helpers_executable(server_dir: &Path) {
    let prebuilds = server_dir.join("node_modules/node-pty/prebuilds");
    let Ok(platforms) = fs::read_dir(&prebuilds) else {
        return;
    };
    for platform in platforms.flatten() {
        let helper = platform.path().join("spawn-helper");
        if !helper.is_file() {
            continue;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&helper, fs::Permissions::from_mode(0o755));
        }
    }
}
