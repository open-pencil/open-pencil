//! The questions agents ask the person, and the window that asks them. Only the app opens the
//! window, under a label no other window can take, and only that window can answer: the editor
//! hears that an agent is waiting, never the question's handle.

use parking_lot::Mutex;
use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::oneshot;

/// The permission window's label, which its capability and the answer command check.
pub const WINDOW: &str = "permission";
/// What the window hears when the questions change.
const CHANGED_EVENT: &str = "permission:changed";

/// What an agent asks.
#[derive(Clone, Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Question {
    /// To run a tool: the request's `toolCall` and `options`, as ACP sends them.
    Tool { agent: String, params: Value },
    /// To switch to a mode in which it runs tools without asking.
    Mode { agent: String, mode: String },
    /// For an OpenPencil tool to read or write a file the caller named. `client` is the MCP
    /// client's own name, empty when it gave none.
    File {
        client: String,
        tool: String,
        write: bool,
        path: String,
    },
}

/// The person's answer.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Reply {
    /// One of the tool request's options, or `allow` for a mode.
    Chose(String),
    /// Refused: the window closed, the question timed out, or the person declined.
    Refused,
    /// The turn that asked was stopped.
    Cancelled,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    id: u64,
    #[serde(flatten)]
    question: Question,
}

struct Pending {
    shown: Shown,
    process: u32,
    session: String,
    reply: oneshot::Sender<Reply>,
}

#[derive(Default)]
struct Queue {
    pending: Vec<Pending>,
    /// Whether the app is closing the window because nothing waited, so its closing refuses
    /// nothing: a question asked meanwhile goes to the next window.
    emptied: bool,
    /// The programs that ended, whose questions are cancelled however late they come in.
    /// Program ids are never reused.
    ended: HashSet<u32>,
}

#[derive(Default)]
pub struct Permissions {
    next: AtomicU64,
    queue: Mutex<Queue>,
}

impl Permissions {
    /// Queues a question from `process` and shows the window; the reply settles once answered.
    pub fn ask<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        question: Question,
        process: u32,
        session: String,
    ) -> (u64, oneshot::Receiver<Reply>) {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (reply, answer) = oneshot::channel();
        {
            let mut queue = self.queue.lock();
            // A program that ended between reading its request and asking gets no question.
            if queue.ended.contains(&process) {
                let _ = reply.send(Reply::Cancelled);
                return (id, answer);
            }
            queue.pending.push(Pending {
                shown: Shown { id, question },
                process,
                session,
                reply,
            });
        }
        show(app);
        (id, answer)
    }

    /// A program ended: what it asks, now or later, is cancelled.
    pub fn ended<R: Runtime>(&self, app: &AppHandle<R>, process: u32) {
        self.queue.lock().ended.insert(process);
        self.cancel(app, process, None);
    }

    /// Settles the question `id`, if it still waits.
    pub fn settle<R: Runtime>(&self, app: &AppHandle<R>, id: u64, reply: Reply) {
        self.settle_where(app, reply, |pending| pending.shown.id == id);
    }

    /// Cancels what `process` asks, in one session or all of them.
    pub fn cancel<R: Runtime>(&self, app: &AppHandle<R>, process: u32, session: Option<&str>) {
        self.settle_where(app, Reply::Cancelled, |pending| {
            pending.process == process && session.is_none_or(|session| pending.session == session)
        });
    }

    fn settle_where<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        reply: Reply,
        matches: impl Fn(&Pending) -> bool,
    ) {
        let window = app.get_webview_window(WINDOW);
        let (settled, empty) = {
            let mut queue = self.queue.lock();
            let (settled, kept): (Vec<Pending>, Vec<Pending>) = std::mem::take(&mut queue.pending)
                .into_iter()
                .partition(matches);
            queue.pending = kept;
            let empty = queue.pending.is_empty();
            if empty && window.is_some() && !settled.is_empty() {
                queue.emptied = true;
            }
            (settled, empty)
        };
        if settled.is_empty() {
            return;
        }
        for pending in settled {
            let _ = pending.reply.send(reply.clone());
        }
        match window {
            Some(window) if empty => {
                if window.destroy().is_err() {
                    self.queue.lock().emptied = false;
                }
            }
            _ => {
                let _ = app.emit_to(WINDOW, CHANGED_EVENT, ());
            }
        }
    }

    /// The window closed: if the person closed it, what it asked is refused. A question asked
    /// while the app closed it opens the window again.
    fn closed<R: Runtime>(&self, app: &AppHandle<R>) {
        let (refused, waiting) = {
            let mut queue = self.queue.lock();
            let refused = if std::mem::take(&mut queue.emptied) {
                Vec::new()
            } else {
                std::mem::take(&mut queue.pending)
            };
            (refused, !queue.pending.is_empty())
        };
        for pending in refused {
            let _ = pending.reply.send(Reply::Refused);
        }
        if waiting {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { show(&app) });
        }
    }

    fn shown(&self) -> Vec<Shown> {
        self.queue
            .lock()
            .pending
            .iter()
            .map(|pending| pending.shown.clone())
            .collect()
    }
}

/// Opens the window, or brings it forward and tells it the questions changed.
fn show<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = app.emit_to(WINDOW, CHANGED_EVENT, ());
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    // The window opens at about a question's height and then fits the one it shows
    // (`useFitWindowHeight` in `src/app/shell/permission/fit.ts`); at its smallest the answers stay
    // in view and the rest scrolls.
    let built =
        WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App("pages/permission.html".into()))
            .title("OpenPencil")
            .inner_size(460.0, 240.0)
            .min_inner_size(380.0, 160.0)
            .always_on_top(true)
            .center()
            .focused(true)
            .build();
    match built {
        Ok(window) => {
            let app = app.clone();
            window.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    app.state::<Permissions>().closed(&app);
                }
            });
        }
        // Another ask opened it first: that window shows every question.
        Err(_) if app.get_webview_window(WINDOW).is_some() => {
            let _ = app.emit_to(WINDOW, CHANGED_EVENT, ());
        }
        Err(error) => {
            eprintln!("[permission] could not open the window: {error}");
            app.state::<Permissions>()
                .settle_where(app, Reply::Refused, |_| true);
        }
    }
}

fn from_window<R: Runtime>(webview: &tauri::Webview<R>) -> Result<(), String> {
    if webview.label() == WINDOW {
        Ok(())
    } else {
        Err("Only the permission window answers agents.".to_owned())
    }
}

/// The questions waiting, oldest first.
#[tauri::command]
pub fn permission_questions<R: Runtime>(
    webview: tauri::Webview<R>,
    permissions: tauri::State<'_, Permissions>,
) -> Result<Vec<Shown>, String> {
    from_window(&webview)?;
    Ok(permissions.shown())
}

/// Answers the question `id` with one of its options, or refuses it with none.
#[tauri::command]
pub fn permission_answer<R: Runtime>(
    app: AppHandle<R>,
    webview: tauri::Webview<R>,
    permissions: tauri::State<'_, Permissions>,
    id: u64,
    option: Option<String>,
) -> Result<(), String> {
    from_window(&webview)?;
    permissions.settle(&app, id, option.map_or(Reply::Refused, Reply::Chose));
    Ok(())
}
