use core::slice;
use std::alloc::{alloc as rust_alloc, dealloc as rust_dealloc, Layout};

#[no_mangle]
pub extern "C" fn engine_version() -> u32 {
    100
}

#[no_mangle]
pub extern "C" fn vx_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return core::ptr::null_mut();
    }
    match Layout::from_size_align(len, 1) {
        Ok(layout) => unsafe { rust_alloc(layout) },
        Err(_) => core::ptr::null_mut(),
    }
}

#[no_mangle]
pub extern "C" fn vx_dealloc(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    if let Ok(layout) = Layout::from_size_align(len, 1) {
        unsafe { rust_dealloc(ptr, layout) };
    }
}

#[inline]
fn fold_ascii(b: u8) -> u8 {
    if b.is_ascii_uppercase() {
        b + 32
    } else {
        b
    }
}

fn find_ci(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    let last = haystack.len() - needle.len();
    for i in 0..=last {
        let mut ok = true;
        for j in 0..needle.len() {
            if fold_ascii(haystack[i + j]) != fold_ascii(needle[j]) {
                ok = false;
                break;
            }
        }
        if ok {
            return Some(i);
        }
    }
    None
}

/// Puntúa la coincidencia de búsqueda (título + sinopsis) con bonificación por rating, año y destacado.
#[no_mangle]
pub extern "C" fn score_search(
    query_ptr: *const u8,
    query_len: usize,
    title_ptr: *const u8,
    title_len: usize,
    overview_ptr: *const u8,
    overview_len: usize,
    rating_x10: u32,
    year: u32,
    is_top: u32,
) -> u32 {
    if query_ptr.is_null() || query_len == 0 || title_ptr.is_null() {
        return 0;
    }
    let query = unsafe { slice::from_raw_parts(query_ptr, query_len) };
    let title = unsafe { slice::from_raw_parts(title_ptr, title_len) };
    let overview = if overview_ptr.is_null() || overview_len == 0 {
        &[][..]
    } else {
        unsafe { slice::from_raw_parts(overview_ptr, overview_len) }
    };

    let mut score: u32 = 0;

    if let Some(pos) = find_ci(title, query) {
        if pos == 0 && title.len() == query.len() {
            score += 1400;
        } else if pos == 0 {
            score += 1000;
        } else {
            score += 700;
        }
    } else {
        let mut hits: u32 = 0;
        for token in query.split(|&b| b == b' ') {
            if token.len() < 2 {
                continue;
            }
            if find_ci(title, token).is_some() {
                hits += 1;
                score += 260;
            } else if find_ci(overview, token).is_some() {
                hits += 1;
                score += 95;
            }
        }
        if hits == 0 && find_ci(overview, query).is_some() {
            score += 240;
        }
    }

    if score == 0 {
        return 0;
    }

    let rating_bonus = rating_x10.min(100);
    let year_bonus = year.saturating_sub(1990).min(45);
    let top_bonus = if is_top > 0 { 80 } else { 0 };
    score + rating_bonus + year_bonus + top_bonus
}

/// Ranking general en Rust (rating, frescura del año y bandera Top).
#[no_mangle]
pub extern "C" fn rank_catalog_item(rating_x10: u32, year: u32, is_top: u32) -> u32 {
    let rating_part = rating_x10.min(100) * 14;
    let year_part = year.saturating_sub(1975).min(60) * 6;
    let top_part = if is_top > 0 { 220 } else { 0 };
    rating_part + year_part + top_part
}
