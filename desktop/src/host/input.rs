//! A program's standard input. One thread per program writes what was queued, in the order it
//! was queued, apart from the process table: a program that stops reading blocks only its own
//! writes, never a Stop or another program.

use std::sync::mpsc;
use std::sync::Arc;

use parking_lot::Mutex;

use tauri_plugin_shell::process::CommandChild;
use tokio::sync::oneshot;

/// The outcome of a queued write, once the program took it or failed to.
pub type Written = oneshot::Receiver<Result<(), String>>;

const STOPPED: &str = "The program has stopped.";

struct Write {
    bytes: Vec<u8>,
    done: oneshot::Sender<Result<(), String>>,
    /// Whether a failure ends the program: no one waits on the write to hear of it.
    ends_on_failure: bool,
}

#[derive(Clone)]
pub struct Input {
    child: Arc<Mutex<Option<CommandChild>>>,
    queue: mpsc::Sender<Write>,
}

impl Input {
    pub fn new(child: CommandChild) -> Self {
        let child = Arc::new(Mutex::new(Some(child)));
        let (queue, writes) = mpsc::channel::<Write>();
        let writer = Arc::clone(&child);
        // Ends once every handle to the queue is gone, with the program's entry.
        std::thread::spawn(move || {
            for write in writes {
                let _ = write
                    .done
                    .send(write_to(&writer, &write.bytes, write.ends_on_failure));
            }
        });
        Self { child, queue }
    }

    /// Queues whole lines, each ending in `\n`, as one write: a failure stops the rest.
    pub fn lines(&self, lines: Vec<String>) -> Written {
        self.queue(framed(lines), false)
    }

    /// Queues whole lines no one waits on, such as an answer to the program. A program that
    /// stopped reading can be answered no more: it ends, which fails what the editor still waits
    /// on, such as a session the app holds back.
    pub fn send(&self, lines: Vec<String>) {
        drop(self.queue(framed(lines), true));
    }

    /// Queues bytes as they are.
    pub fn bytes(&self, bytes: Vec<u8>) -> Written {
        self.queue(bytes, false)
    }

    fn queue(&self, bytes: Vec<u8>, ends_on_failure: bool) -> Written {
        let (done, written) = oneshot::channel();
        let write = Write {
            bytes,
            done,
            ends_on_failure,
        };
        if write.bytes.is_empty() {
            let _ = write.done.send(Ok(()));
        } else if let Err(mpsc::SendError(write)) = self.queue.send(write) {
            let _ = write.done.send(Err(STOPPED.to_owned()));
        }
        written
    }

    /// Takes the program's handle to kill it, unless a write blocked on it holds the handle.
    pub fn take(&self) -> Option<CommandChild> {
        self.child.try_lock().and_then(|mut child| child.take())
    }
}

fn framed(lines: Vec<String>) -> Vec<u8> {
    let mut bytes = Vec::new();
    for line in lines {
        bytes.extend_from_slice(line.as_bytes());
        bytes.push(b'\n');
    }
    bytes
}

/// Writes to the program, ending it on a failure when asked: the lock is held throughout, so no
/// later write gets between the failure and the end.
fn write_to(
    child: &Mutex<Option<CommandChild>>,
    bytes: &[u8],
    ends_on_failure: bool,
) -> Result<(), String> {
    let mut child = child.lock();
    let written = child
        .as_mut()
        .ok_or_else(|| STOPPED.to_owned())?
        .write(bytes)
        .map_err(|e| e.to_string());
    if written.is_err() && ends_on_failure {
        if let Some(child) = child.take() {
            let _ = child.kill();
        }
    }
    written
}

/// The outcome of a write the caller waits for.
pub async fn written(written: Written) -> Result<(), String> {
    written.await.unwrap_or_else(|_| Err(STOPPED.to_owned()))
}
