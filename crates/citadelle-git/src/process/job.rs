//! A Windows Job Object with kill-on-close (spec §4, Lifetime).

use std::io;
use std::os::windows::io::AsRawHandle;
use std::process::Child;

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, TH32CS_SNAPTHREAD, THREADENTRY32, Thread32First, Thread32Next,
};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject, TerminateJobObject,
};
use windows_sys::Win32::System::Threading::{OpenThread, ResumeThread, THREAD_SUSPEND_RESUME};

pub(crate) const CREATE_NO_WINDOW: u32 = 0x0800_0000;
pub(crate) const CREATE_SUSPENDED: u32 = 0x0000_0004;
pub(crate) const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
/// What `CreateProcess` fails with when the job it runs in refuses breakaway.
pub(crate) const ERROR_ACCESS_DENIED: i32 = 5;

/// Exit code given to processes killed through the job.
const KILLED: u32 = 1;

/// An owned Job Object handle; closing it kills every process still inside.
pub(crate) struct Job(HANDLE);

// SAFETY: a Job Object handle is a kernel handle, usable from any thread.
unsafe impl Send for Job {}
unsafe impl Sync for Job {}

impl Job {
    pub(crate) fn new() -> io::Result<Job> {
        // SAFETY: plain Win32 calls; the handle is owned by `Job` from here on.
        unsafe {
            let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if handle.is_null() {
                return Err(io::Error::last_os_error());
            }
            let job = Job(handle);
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                job.0,
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if ok == 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(job)
        }
    }

    /// Puts a child started with `CREATE_SUSPENDED` in the job, then resumes it.
    pub(crate) fn adopt(&self, child: &Child) -> io::Result<()> {
        // SAFETY: the child's handle stays valid while `child` is borrowed.
        let ok = unsafe { AssignProcessToJobObject(self.0, child.as_raw_handle() as HANDLE) };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: as above; the handle has PROCESS_ALL_ACCESS from CreateProcess.
        let status = unsafe { NtResumeProcess(child.as_raw_handle() as HANDLE) };
        if status >= 0 {
            return Ok(());
        }
        resume(child.id())
    }

    /// Kills every process in the job.
    pub(crate) fn terminate(&self) -> io::Result<()> {
        // SAFETY: `self.0` is a valid job handle.
        if unsafe { TerminateJobObject(self.0, KILLED) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        // SAFETY: `self.0` is owned and closed once; kill-on-close ends the tree.
        unsafe { CloseHandle(self.0) };
    }
}

#[link(name = "ntdll")]
unsafe extern "system" {
    /// Resumes every thread of a process, from its process handle: `std`
    /// hides the thread handle. An NTSTATUS, negative on failure.
    fn NtResumeProcess(process: HANDLE) -> i32;
}

/// Resumes the only thread of a process started suspended, found by its
/// owning process id: the fallback when [`NtResumeProcess`] fails. The
/// snapshot lists every thread on the system, tens of milliseconds that
/// concurrent starts wait on each other for.
fn resume(process_id: u32) -> io::Result<()> {
    // SAFETY: plain Win32 calls on handles closed before returning.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        let mut entry: THREADENTRY32 = std::mem::zeroed();
        entry.dwSize = size_of::<THREADENTRY32>() as u32;
        let mut result = Err(io::Error::other("the new process has no thread to resume"));
        let mut more = Thread32First(snapshot, &mut entry) != 0;
        while more {
            if entry.th32OwnerProcessID == process_id {
                let thread = OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID);
                if thread.is_null() {
                    result = Err(io::Error::last_os_error());
                } else {
                    result = if ResumeThread(thread) == u32::MAX {
                        Err(io::Error::last_os_error())
                    } else {
                        Ok(())
                    };
                    CloseHandle(thread);
                }
                break;
            }
            more = Thread32Next(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
        result
    }
}
