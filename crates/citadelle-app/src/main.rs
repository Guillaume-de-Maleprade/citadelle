// The release binary is a Windows GUI program: no console window (spec §2).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    citadelle_app::run();
}
