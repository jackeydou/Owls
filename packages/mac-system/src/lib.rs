#![cfg(target_os = "macos")]
#![deny(clippy::all)]
// objc2-app-kit marks some of these calls unsafe in one release and safe in another.
#![allow(unused_unsafe)]

//! The narrow system calls Owlto makes for mini apps: which app is in front, the text selected
//! in it (through Accessibility, or by pressing ⌘C in it and putting the clipboard back),
//! bringing it forward, and pressing ⌘V in it. Reading the selection and pressing keys need
//! Owlto to have Accessibility access; without it they return nothing or false.

use napi::bindgen_prelude::*;
use napi::Task;
use napi_derive::napi;
use objc2::rc::{autoreleasepool, Retained};
use objc2::runtime::ProtocolObject;
use objc2_app_kit::{
    NSApplicationActivationOptions, NSPasteboard, NSPasteboardItem, NSPasteboardType,
    NSPasteboardTypeString, NSPasteboardWriting, NSRunningApplication, NSWorkspace,
};
use objc2_foundation::{NSArray, NSData};
use std::ffi::c_void;
use std::time::{Duration, Instant};

type CFTypeRef = *const c_void;
type AXError = i32;

const AX_SUCCESS: AXError = 0;
const UTF8: u32 = 0x0800_0100;
/// `kCGEventSourceStateCombinedSessionState`.
const COMBINED_SESSION: i32 = 0;
/// `kCGEventSourceStatePrivate`: its events carry only the flags set on them, not the keys the
/// user still holds, such as the hotkey's Option.
const PRIVATE_STATE: i32 = -1;
/// `kCGHIDEventTap`.
const HID_TAP: u32 = 0;
/// `kCGEventFlagMaskCommand`.
const COMMAND: u64 = 0x0010_0000;
/// `kVK_ANSI_V`.
const KEY_V: u16 = 0x09;
/// `kVK_ANSI_C`.
const KEY_C: u16 = 0x08;
/// How often the clipboard is checked while waiting for ⌘C to land.
const COPY_POLL: Duration = Duration::from_millis(10);
/// How long one Accessibility call may wait for a busy app before giving up.
const AX_TIMEOUT_SECONDS: f32 = 0.5;

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn AXUIElementCreateApplication(pid: i32) -> CFTypeRef;
    fn AXUIElementSetMessagingTimeout(element: CFTypeRef, seconds: f32) -> AXError;
    fn AXUIElementCopyAttributeValue(
        element: CFTypeRef,
        attribute: CFTypeRef,
        value: *mut CFTypeRef,
    ) -> AXError;
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventSourceCreate(state: i32) -> CFTypeRef;
    fn CGEventCreateKeyboardEvent(source: CFTypeRef, key: u16, down: bool) -> CFTypeRef;
    fn CGEventSetFlags(event: CFTypeRef, flags: u64);
    fn CGEventPost(tap: u32, event: CFTypeRef);
    fn CGEventPostToPid(pid: i32, event: CFTypeRef);
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(value: CFTypeRef);
    fn CFGetTypeID(value: CFTypeRef) -> usize;
    fn CFStringGetTypeID() -> usize;
    fn CFStringCreateWithBytes(
        allocator: CFTypeRef,
        bytes: *const u8,
        length: isize,
        encoding: u32,
        external: bool,
    ) -> CFTypeRef;
    fn CFStringGetLength(string: CFTypeRef) -> isize;
    fn CFStringGetMaximumSizeForEncoding(length: isize, encoding: u32) -> isize;
    fn CFStringGetCString(string: CFTypeRef, buffer: *mut u8, size: isize, encoding: u32) -> bool;
}

/// A Core Foundation object this code owns, released when dropped.
struct Owned(CFTypeRef);

impl Owned {
    fn new(value: CFTypeRef) -> Option<Self> {
        (!value.is_null()).then_some(Self(value))
    }
}

impl Drop for Owned {
    fn drop(&mut self) {
        unsafe { CFRelease(self.0) }
    }
}

fn cf_string(text: &str) -> Option<Owned> {
    let bytes = text.as_bytes();
    Owned::new(unsafe {
        CFStringCreateWithBytes(
            std::ptr::null(),
            bytes.as_ptr(),
            bytes.len() as isize,
            UTF8,
            false,
        )
    })
}

fn rust_string(value: &Owned) -> Option<String> {
    unsafe {
        if CFGetTypeID(value.0) != CFStringGetTypeID() {
            return None;
        }
        let size = CFStringGetMaximumSizeForEncoding(CFStringGetLength(value.0), UTF8) + 1;
        let mut buffer = vec![0u8; usize::try_from(size).ok()?];
        if !CFStringGetCString(value.0, buffer.as_mut_ptr(), size, UTF8) {
            return None;
        }
        let end = buffer
            .iter()
            .position(|&byte| byte == 0)
            .unwrap_or(buffer.len());
        buffer.truncate(end);
        String::from_utf8(buffer).ok()
    }
}

fn attribute(element: &Owned, name: &str) -> Option<Owned> {
    let name = cf_string(name)?;
    let mut value: CFTypeRef = std::ptr::null();
    let error = unsafe { AXUIElementCopyAttributeValue(element.0, name.0, &mut value) };
    if error != AX_SUCCESS {
        return None;
    }
    Owned::new(value)
}

#[napi(object)]
pub struct FrontmostApp {
    pub pid: i32,
    pub name: Option<String>,
    pub bundle_id: Option<String>,
}

/// The app in front, the one that gets the user's keys. Cheap; safe on the main thread.
#[napi]
pub fn frontmost_app() -> Option<FrontmostApp> {
    autoreleasepool(|_| {
        let app = unsafe { NSWorkspace::sharedWorkspace().frontmostApplication() }?;
        Some(FrontmostApp {
            pid: unsafe { app.processIdentifier() },
            name: unsafe { app.localizedName() }.map(|name| name.to_string()),
            bundle_id: unsafe { app.bundleIdentifier() }.map(|id| id.to_string()),
        })
    })
}

/// Whether Owlto has Accessibility access, without asking for it.
#[napi]
pub fn accessibility_trusted() -> bool {
    unsafe { AXIsProcessTrusted() }
}

pub struct SelectedText {
    pid: i32,
}

impl Task for SelectedText {
    type Output = Option<String>;
    type JsValue = Option<String>;

    fn compute(&mut self) -> Result<Self::Output> {
        if !unsafe { AXIsProcessTrusted() } {
            return Ok(None);
        }
        let Some(app) = Owned::new(unsafe { AXUIElementCreateApplication(self.pid) }) else {
            return Ok(None);
        };
        unsafe { AXUIElementSetMessagingTimeout(app.0, AX_TIMEOUT_SECONDS) };
        let text = attribute(&app, "AXFocusedUIElement")
            .and_then(|focused| attribute(&focused, "AXSelectedText"))
            .and_then(|selected| rust_string(&selected));
        Ok(text.filter(|text| !text.is_empty()))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

/// The text selected in the focused element of the app with this process id, or null when
/// there is none, the app does not report it through Accessibility, or Owlto lacks
/// Accessibility access. Asks the other app, which may be slow, so it runs off the main thread.
#[napi(ts_return_type = "Promise<string | null>")]
pub fn selected_text(pid: i32) -> AsyncTask<SelectedText> {
    AsyncTask::new(SelectedText { pid })
}

/// Brings the app with this process id forward. False when it has quit.
#[napi]
pub fn activate(pid: i32) -> bool {
    autoreleasepool(|_| {
        unsafe { NSRunningApplication::runningApplicationWithProcessIdentifier(pid) }.is_some_and(
            |app| unsafe { app.activateWithOptions(NSApplicationActivationOptions::empty()) },
        )
    })
}

/// Presses ⌘V for whichever app has the keyboard. False without Accessibility access, when
/// macOS drops the key events.
#[napi]
pub fn press_paste() -> bool {
    unsafe {
        if !AXIsProcessTrusted() {
            return false;
        }
        let Some(source) = Owned::new(CGEventSourceCreate(COMBINED_SESSION)) else {
            return false;
        };
        for down in [true, false] {
            let Some(event) = Owned::new(CGEventCreateKeyboardEvent(source.0, KEY_V, down)) else {
                return false;
            };
            CGEventSetFlags(event.0, COMMAND);
            CGEventPost(HID_TAP, event.0);
        }
        true
    }
}

/// Every type of every item on the clipboard, copied out so it can be written back as it was.
type Snapshot = Vec<Vec<(Retained<NSPasteboardType>, Retained<NSData>)>>;

fn snapshot(board: &NSPasteboard) -> Snapshot {
    let items = board
        .pasteboardItems()
        .map(|items| items.to_vec())
        .unwrap_or_default();
    items
        .iter()
        .map(|item| {
            item.types()
                .to_vec()
                .into_iter()
                .filter_map(|kind| item.dataForType(&kind).map(|data| (kind, data)))
                .collect::<Vec<_>>()
        })
        .filter(|entries| !entries.is_empty())
        .collect()
}

fn restore(board: &NSPasteboard, saved: &Snapshot) {
    board.clearContents();
    if saved.is_empty() {
        return;
    }
    let items: Vec<Retained<ProtocolObject<dyn NSPasteboardWriting>>> = saved
        .iter()
        .map(|entries| {
            let item = NSPasteboardItem::new();
            for (kind, data) in entries {
                item.setData_forType(data, kind);
            }
            ProtocolObject::from_retained(item)
        })
        .collect();
    board.writeObjects(&NSArray::from_retained_slice(&items));
}

/// Presses ⌘C in the app with this process id, with only Command held whatever keys the user
/// still holds. Sent to that app, so it lands even when another app has the keyboard.
fn press_copy(pid: i32) -> bool {
    unsafe {
        let Some(source) = Owned::new(CGEventSourceCreate(PRIVATE_STATE)) else {
            return false;
        };
        for down in [true, false] {
            let Some(event) = Owned::new(CGEventCreateKeyboardEvent(source.0, KEY_C, down)) else {
                return false;
            };
            CGEventSetFlags(event.0, COMMAND);
            CGEventPostToPid(pid, event.0);
        }
        true
    }
}

pub struct CopiedText {
    pid: i32,
    timeout: Duration,
}

impl Task for CopiedText {
    type Output = Option<String>;
    type JsValue = Option<String>;

    fn compute(&mut self) -> Result<Self::Output> {
        if !unsafe { AXIsProcessTrusted() } {
            return Ok(None);
        }
        Ok(autoreleasepool(|_| {
            let board = NSPasteboard::generalPasteboard();
            let saved = snapshot(&board);
            let before = board.changeCount();
            if !press_copy(self.pid) {
                return None;
            }
            let deadline = Instant::now() + self.timeout;
            let mut after = before;
            while after == before && Instant::now() < deadline {
                std::thread::sleep(COPY_POLL);
                after = board.changeCount();
            }
            // Nothing new on the clipboard: no selection, or the app ignored ⌘C. What is
            // there is the user's own, not the selection.
            if after == before {
                return None;
            }
            // An app may clear the clipboard and write it in separate steps.
            loop {
                std::thread::sleep(COPY_POLL);
                let now = board.changeCount();
                if now == after || Instant::now() >= deadline {
                    after = now;
                    break;
                }
                after = now;
            }
            let text = board
                .stringForType(unsafe { NSPasteboardTypeString })
                .map(|text| text.to_string());
            // Put the user's clipboard back, unless something else wrote it meanwhile.
            if board.changeCount() == after {
                restore(&board, &saved);
            }
            text.filter(|text| !text.is_empty())
        }))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

/// The text selected in the app with this process id, read by pressing ⌘C in it: waits up to
/// `timeoutMs` for the clipboard to change, takes its text, and writes back everything that
/// was on the clipboard before, every type of every item. Null when the clipboard did not
/// change in time (nothing selected, or the app ignored ⌘C), when what was copied has no text,
/// or without Accessibility access. Call it while that app is still in front.
#[napi(ts_return_type = "Promise<string | null>")]
pub fn copy_selected_text(pid: i32, timeout_ms: u32) -> AsyncTask<CopiedText> {
    AsyncTask::new(CopiedText {
        pid,
        timeout: Duration::from_millis(u64::from(timeout_ms)),
    })
}
