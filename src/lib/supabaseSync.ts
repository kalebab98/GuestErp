// Live Supabase Synchronization & Storage Layer for GuestCare
// Syncs settings, requests, comments, feedback, and photo uploads with schema `guestcare`

import { supabase, isSupabaseConfigured, isDemoMode } from './supabase';
import { Category, GuestRequest, RequestComment, GuestFeedback, FeedbackAction, GuestHealthRecord, PortalSession } from '@/types/guestcare';



export function canUseLiveSupabase(): boolean {
  return isSupabaseConfigured && !isDemoMode && typeof window !== 'undefined';
}

// Guest pages always use the validated QR credential, even in a staff browser.
function isStaffPage() { return window.location.pathname.startsWith('/staff'); }
function guestToken() { return window.location.pathname.startsWith('/portal') ? sessionStorage.getItem('guestcare_token') : null; }

// --- Settings / Portal Config Sync (guestcare.settings) ---

export async function fetchAllSettingsFromSupabase(): Promise<Record<string, any> | null> {
  if (!canUseLiveSupabase()) return null;
  try {
    if (!isStaffPage()) {
      const token = guestToken();
      if (!token) return {};
      const { data, error } = await supabase.rpc('guest_settings', { token });
      return error ? null : data;
    }
    const { data, error } = await supabase.from('settings').select('key, value');
    if (error || !data) return null;
    const map: Record<string, any> = {};
    data.forEach((row: { key: string; value: any }) => {
      map[row.key] = row.value;
    });
    return map;
  } catch {
    return null;
  }
}

export async function upsertSettingToSupabase(key: string, value: unknown, description?: string,
  expected?: { exists: boolean; value: unknown }): Promise<void> {
  if (!canUseLiveSupabase()) return;
  if (!expected) throw new Error('Settings are still loading. Try again shortly.');
  const { data, error } = await supabase.rpc('staff_save_setting', {
    setting_key: key, setting_value: value, expected_exists: expected.exists,
    expected_value: expected.value ?? null, setting_description: description || `GuestCare portal setting: ${key}`,
  });
  assertSuccess(error);
  if (data !== true) throw new Error('Another staff member changed this setting. Refresh and try again.');
}

// --- Categories ID Resolution (maps app category codes to live DB UUIDs) ---

let categoryCodeToUuidCache: Record<string, string> | null = null;

export async function resolveCategoryUuid(categoryCode: string): Promise<string | null> {
  if (!canUseLiveSupabase()) return null;
  try {
    if (!categoryCodeToUuidCache) {
      const { data, error } = await supabase.from('categories').select('id, code');
      if (error || !data) return null;
      categoryCodeToUuidCache = {};
      data.forEach((row: { id: string; code: string }) => {
        categoryCodeToUuidCache![row.code] = row.id;
      });
    }
    return categoryCodeToUuidCache[categoryCode] || null;
  } catch {
    return null;
  }
}

export async function fetchLiveCategoriesFromSupabase(): Promise<Category[] | null> {
  if (!canUseLiveSupabase()) return null;
  try {
    const { data, error } = await supabase.from('categories').select('*').order('display_order');
    if (error || !data) return null;
    return data.map(c => ({
      id: c.id, code: c.code, name: c.name, shortName: c.short_name || c.name,
      tagline: c.tagline || c.description || '', description: c.description || '',
      defaultDepartment: c.default_department, defaultPriority: c.default_priority,
      slaMinutes: c.sla_minutes, iconName: c.icon_name, displayOrder: c.display_order,
      isActive: c.is_active, createdAt: c.created_at,
    }));
  } catch { return null; }
}

// --- Requests & Comments Sync (guestcare.requests, guestcare.comments) ---

// Confirm every mutation with the database; never fabricate a successful response.
function assertSuccess(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export async function insertRequestToSupabase(req: GuestRequest, categoryCode: string): Promise<GuestRequest> {
  if (!canUseLiveSupabase()) return req;
  const categoryUuid = await resolveCategoryUuid(categoryCode);
  if (!categoryUuid) throw new Error('Selected service category is not configured in the database.');
  const { data, error } = await supabase.rpc('guest_create_request', {
    token: guestToken(),
    payload: {
      id: req.id,
      reservation_ref: req.reservationRef,
      apartment_ref: req.apartmentRef,
      guest_name: req.guestName,
      category_id: categoryUuid,
      title: req.title,
      description: req.description,
      priority: req.priority,
      assigned_department: req.assignedDepartment,
      subcategory_id: req.subcategoryId || null,
      subcategory_name: req.subcategoryName || null,
      requested_items: req.requestedItems || [],
      preferred_time_window: req.preferredTimeWindow || null,
      room_access_permission: req.roomAccessPermission ?? null,
      attachments: req.attachments || [],
    },
  });
  assertSuccess(error);
  if (!data) throw new Error('The request was not confirmed by the database.');
  return { ...req, ticketNumber: data.ticket_number, createdAt: data.created_at, updatedAt: data.updated_at,
    attachments:(data.attachments||[]).map((a:any)=>({id:a.id,requestId:a.request_id,fileName:a.file_name,filePath:a.file_path,fileSize:a.file_size,mimeType:a.mime_type,uploadedBy:a.uploaded_by,createdAt:a.created_at})) };
}

export async function updateRequestInSupabase(req: GuestRequest, expectedUpdatedAt: string): Promise<GuestRequest> {
  if (!canUseLiveSupabase()) return req;
  if (!isStaffPage()) {
    const { data, error } = await supabase.rpc('guest_confirm_resolution', {
      token: guestToken(), request_id: req.id, satisfied: req.guestSatisfaction === 'satisfied',
      reason: req.reopenReason || null, expected_updated_at: expectedUpdatedAt,
    });
    assertSuccess(error);
    if (!data) throw new Error('Confirmation was not saved.');
    return { ...req, updatedAt: data.updated_at, guestConfirmedAt: data.guest_confirmed_at };
  }
  const { data, error } = await supabase.from('requests')
    .update({
      status: req.status,
      priority: req.priority,
      assigned_department: req.assignedDepartment,
      assigned_staff_id: req.assignedStaffId || null,
      assigned_staff_name: req.assignedStaffName || null,
      assignment_notes: req.assignmentNotes || null,
      resolution_notes: req.resolutionNotes || null,
      resolved_at: req.resolvedAt || null,
      closed_at: req.closedAt || null,
      guest_confirmed_at: req.guestConfirmedAt || null,
      guest_satisfaction: req.guestSatisfaction || null,
      reopen_count: req.reopenCount,
      reopen_reason: req.reopenReason || null,
      updated_at: req.updatedAt,
    })
    .eq('id', req.id).eq('updated_at', expectedUpdatedAt)
    .select('updated_at').maybeSingle();
  assertSuccess(error);
  if (!data) throw new Error('This request changed on another device. Refresh and try again.');
  return { ...req, updatedAt: data.updated_at };
}

export async function insertCommentToSupabase(comment: RequestComment): Promise<RequestComment> {
  if (!canUseLiveSupabase()) return comment;
  if (!isStaffPage()) {
    const { data, error } = await supabase.rpc('guest_add_comment', {
      token: guestToken(), request_id: comment.requestId, content: comment.content,
    });
    assertSuccess(error);
    if (!data) throw new Error('Comment was not saved.');
    return { ...comment, id: data.id, createdAt: data.created_at };
  }
  const { data, error } = await supabase.from('comments').insert({
    request_id: comment.requestId,
    author_type: comment.authorType,
    author_name: comment.authorName,
    content: comment.content,
    is_internal: comment.isInternal,
  }).select('id, created_at, author_id, author_name, author_type').single();
  assertSuccess(error);
  if (!data) throw new Error('Comment was not saved.');
  return { ...comment, id: data.id, createdAt: data.created_at, authorId: data.author_id, authorName: data.author_name, authorType: data.author_type };
}

export async function insertFeedbackToSupabase(fb: GuestFeedback): Promise<GuestFeedback> {
  if (!canUseLiveSupabase()) return fb;
  const { data, error } = await supabase.rpc('guest_submit_feedback', { token: guestToken(), payload: {
    reservation_ref: fb.reservationRef,
    apartment_ref: fb.apartmentRef,
    guest_name: fb.guestName,
    overall_rating: fb.overallRating,
    cleanliness_rating: fb.cleanlinessRating || null,
    staff_rating: fb.staffRating || null,
    comfort_rating: fb.comfortRating || null,
    comments: fb.comments || null,
    is_anonymous: fb.isAnonymous,
    status: fb.status,
  } });
  assertSuccess(error);
  if (!data) throw new Error('Feedback was not saved.');
  return { ...fb, id: data.id, createdAt: data.created_at, updatedAt: data.updated_at };
}

// Read in bounded pages; avoid silently dropping historical records due to
// PostgREST's default maximum row count. Tables use stable UUID tie-breaks.
async function readAllRows(table: string, sort = 'created_at', ascending = true): Promise<{ data: any[]; error: any }> {
  const data: any[] = [];
  const pageSize = 300;
  for (let start = 0; ; start += pageSize) {
    const page = await supabase.from(table).select('*').order(sort, { ascending })
      .order('id', { ascending: true }).range(start, start + pageSize - 1);
    if (page.error || !page.data) return { data: [], error: page.error || new Error('Missing data') };
    data.push(...page.data);
    if (page.data.length < pageSize) return { data, error: null };
  }
}

export async function fetchLiveGuestHealthFromSupabase(): Promise<GuestHealthRecord[] | null> {
  if (!canUseLiveSupabase()) return null;
  if (!isStaffPage()) return [];
  try {
    const { data, error } = await readAllRows('guest_health', 'last_calculated_at', false);
    if (error || !data) return null;
    return data.map(r => ({
      id: r.id, reservationRef: r.reservation_ref, apartmentRef: r.apartment_ref,
      guestName: r.guest_name, status: r.status, score: r.score, reasons: r.reasons,
      lastCalculatedAt: r.last_calculated_at, updatedAt: r.updated_at,
    }));
  } catch { return null; }
}

// --- Live Hydration (Requests, Comments, Status History, Feedback) ---

export async function fetchLiveRequestsFromSupabase(): Promise<GuestRequest[] | null> {
  if (!canUseLiveSupabase()) return null;
  try {
    let reqRes: any, cmtRes: any, histRes: any, catRes: any, attRes: any;
    if (!isStaffPage()) {
      const token = guestToken();
      if (!token) return [];
      const { data, error } = await supabase.rpc('guest_requests', { token });
      if (error || !data) return null;
      reqRes = { data: data.requests };
      cmtRes = { data: data.comments };
      histRes = { data: data.history };
      catRes = { data: data.categories };
      attRes = { data: data.attachments || [] };
    } else {
      [reqRes, cmtRes, histRes, catRes, attRes] = await Promise.all([
        readAllRows('requests', 'created_at', false),
        readAllRows('comments'),
        readAllRows('status_history'),
        supabase.from('categories').select('id, code'),
        readAllRows('attachments'),
      ]);
    }
    if ([reqRes, cmtRes, histRes, catRes, attRes].some(r => r.error) || !reqRes.data) return null;

    const catUuidToCode: Record<string, string> = {};
    (catRes.data || []).forEach((c: any) => {
      catUuidToCode[c.id] = c.code;
    });

    const commentsByReq: Record<string, RequestComment[]> = {};
    (cmtRes.data || []).forEach((c: any) => {
      if (!commentsByReq[c.request_id]) commentsByReq[c.request_id] = [];
      commentsByReq[c.request_id].push({
        id: c.id,
        requestId: c.request_id,
        authorType: c.author_type,
        authorId: c.author_id || undefined,
        authorName: c.author_name,
        content: c.content,
        isInternal: Boolean(c.is_internal),
        createdAt: c.created_at,
      });
    });

    const historyByReq: Record<string, any[]> = {};
    (histRes.data || []).forEach((h: any) => {
      if (!historyByReq[h.request_id]) historyByReq[h.request_id] = [];
      historyByReq[h.request_id].push({
        id: h.id,
        requestId: h.request_id,
        fromStatus: h.from_status || undefined,
        toStatus: h.to_status,
        changedByType: h.changed_by_type,
        changedById: h.changed_by_id || undefined,
        changedByName: h.changed_by_name,
        changeReason: h.change_reason || undefined,
        createdAt: h.created_at,
      });
    });

    return reqRes.data.map((r: any) => ({
      id: r.id,
      ticketNumber: r.ticket_number,
      reservationRef: r.reservation_ref,
      apartmentRef: r.apartment_ref,
      guestName: r.guest_name,
      categoryId: catUuidToCode[r.category_id] || r.category_id,
      subcategoryId: r.subcategory_id || undefined,
      subcategoryName: r.subcategory_name || undefined,
      requestedItems: r.requested_items || [],
      preferredTimeWindow: r.preferred_time_window || undefined,
      roomAccessPermission: r.room_access_permission ?? undefined,
      attachments: (attRes.data || []).filter((a: any) => a.request_id === r.id).map((a: any) => ({
        id: a.id, requestId: a.request_id, fileName: a.file_name,
        filePath: a.file_path, fileSize: a.file_size, mimeType: a.mime_type,
        uploadedBy: a.uploaded_by, createdAt: a.created_at,
      })),
      title: r.title,
      description: r.description,
      priority: r.priority,
      status: r.status,
      assignedDepartment: r.assigned_department,
      assignedStaffId: r.assigned_staff_id || undefined,
      assignedStaffName: r.assigned_staff_name || undefined,
      assignmentNotes: r.assignment_notes || undefined,
      resolutionNotes: r.resolution_notes || undefined,
      resolvedAt: r.resolved_at || undefined,
      closedAt: r.closed_at || undefined,
      guestConfirmedAt: r.guest_confirmed_at || undefined,
      guestSatisfaction: r.guest_satisfaction || undefined,
      reopenCount: r.reopen_count || 0,
      reopenReason: r.reopen_reason || undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      comments: (commentsByReq[r.id] || []).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      statusHistory: historyByReq[r.id] || [],
    }));
  } catch {
    return null;
  }
}

export async function fetchLiveFeedbackFromSupabase(): Promise<GuestFeedback[] | null> {
  if (!canUseLiveSupabase()) return null;
  if (!isStaffPage()) return [];
  try {
    const { data, error } = await readAllRows('feedback','created_at',false);
    if (error || !data) return null;
    return data.map((f: any) => ({
      id: f.id,
      reservationRef: f.reservation_ref,
      apartmentRef: f.apartment_ref,
      guestName: f.guest_name,
      overallRating: f.overall_rating,
      cleanlinessRating: f.cleanliness_rating || undefined,
      staffRating: f.staff_rating || undefined,
      comfortRating: f.comfort_rating || undefined,
      comments: f.comments || undefined,
      isAnonymous: Boolean(f.is_anonymous),
      status: f.status,
      createdAt: f.created_at,
      updatedAt: f.updated_at,
    }));
  } catch {
    return null;
  }
}

export async function fetchFeedbackActionsFromSupabase(): Promise<FeedbackAction[] | null> {
  if (!canUseLiveSupabase()) return null;
  if (!isStaffPage()) return [];
  try {
    const { data, error } = await readAllRows('feedback_actions');
    if (error || !data) return null;
    return data.map(a => ({
      id: a.id, feedbackId: a.feedback_id, staffId: a.staff_id || undefined,
      staffName: a.staff_name, actionType: a.action_type, notes: a.notes, createdAt: a.created_at,
    }));
  } catch { return null; }
}

export async function insertFeedbackActionToSupabase(action: FeedbackAction): Promise<FeedbackAction> {
  if (!canUseLiveSupabase()) return action;
  const { data, error } = await supabase.rpc('record_feedback_action', {
    payload: {
      feedback_id: action.feedbackId, staff_name: action.staffName,
      action_type: action.actionType, notes: action.notes,
    },
  });
  assertSuccess(error);
  if (!data) throw new Error('Feedback action was not saved.');
  return { ...action, id: data.id, createdAt: data.created_at, staffId: data.staff_id, staffName: data.staff_name };
}

// --- Photo Upload to Private Supabase Storage Bucket (guestcare-attachments) ---

export async function uploadAttachmentToSupabase(file: File, folder = 'requests'): Promise<string | null> {
  if (!canUseLiveSupabase()) return null;
  try {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${folder}/${Date.now()}-${safeName}`;
    const { error } = await supabase.storage
      .from('guestcare-attachments')
      .upload(path, file, { contentType: file.type, upsert: false });
    if (error) return null;
    return path;
  } catch {
    return null;
  }
}

// --- Realtime Subscription Helper ---

let channelCount = 0;
export function subscribeToGuestCareRealtime(onUpdate: () => void): () => void {
  if (!canUseLiveSupabase()) return () => {};
  try {
    const channel = supabase
      .channel(`guestcare-live-sync-${++channelCount}`)
      .on('postgres_changes', { event: '*', schema: 'guestcare', table: 'requests' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'guestcare', table: 'settings' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'guestcare', table: 'comments' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'guestcare', table: 'feedback' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'guestcare', table: 'status_history' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'guestcare', table: 'feedback_actions' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'guestcare', table: 'attachments' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'guestcare', table: 'notifications' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'guestcare', table: 'categories' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'guestcare', table: 'guest_health' }, onUpdate)
      .subscribe();

    const polling = window.setInterval(() => { if (!document.hidden) onUpdate(); }, 10000);
    window.addEventListener('focus', onUpdate);
    return () => {
      window.clearInterval(polling);
      window.removeEventListener('focus', onUpdate);
      supabase.removeChannel(channel);
    };
  } catch {
    return () => {};
  }
}


// --- Portal Sessions (Cross-Device QR Code Auth Persistence) ---

export async function insertPortalSessionToSupabase(session: PortalSession): Promise<void> {
  if (!canUseLiveSupabase()) return;
  const { data, error } = await supabase.from('portal_sessions').insert({
      id: session.id,
      reservation_ref: session.reservationRef,
      apartment_ref: session.apartmentRef,
      guest_name: session.guestName,
      guest_email: session.guestEmail || null,
      guest_phone: session.guestPhone || null,
      token_hash: session.tokenHash,
      check_in_date: session.checkInDate,
      check_out_date: session.checkOutDate,
      expires_at: session.expiresAt,
      last_active_at: session.lastActiveAt,
      created_at: session.createdAt,
    }).select('id').single();
  assertSuccess(error);
  if (!data) throw new Error('Portal session could not be saved.');
}

export async function validateGuestTokenInSupabase(token: string): Promise<PortalSession | null> {
  if (!canUseLiveSupabase()) return null;
  const { data, error } = await supabase.rpc('validate_guest_session', { token });
  if (error) {
    // Explicit server rejection is permanent; connectivity or service errors are retryable.
    if (error.code === 'P0001' && error.message === 'Invalid or expired access pass') return null;
    throw new Error(error.message);
  }
  if (!data) return null;
  return {
    id: data.id, reservationRef: data.reservation_ref, apartmentRef: data.apartment_ref,
    guestName: data.guest_name, tokenHash: '', checkInDate: data.check_in_date,
    checkOutDate: data.check_out_date, expiresAt: data.expires_at,
    lastActiveAt: data.last_active_at, createdAt: data.created_at,
  };
}

export async function findPortalSessionByHashInSupabase(tokenHash: string): Promise<PortalSession | null> {
  if (!canUseLiveSupabase()) return null;
  try {
    const { data, error } = await supabase
      .from('portal_sessions')
      .select('*')
      .eq('token_hash', tokenHash)
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;

    return {
      id: data.id,
      reservationRef: data.reservation_ref,
      apartmentRef: data.apartment_ref,
      guestName: data.guest_name,
      guestEmail: data.guest_email || undefined,
      guestPhone: data.guest_phone || undefined,
      tokenHash: data.token_hash,
      checkInDate: data.check_in_date,
      checkOutDate: data.check_out_date,
      expiresAt: data.expires_at,
      revokedAt: data.revoked_at || undefined,
      revocationReason: data.revocation_reason || undefined,
      lastActiveAt: data.last_active_at,
      createdAt: data.created_at,
    };
  } catch {
    return null;
  }
}

export async function updatePortalSessionLastActiveInSupabase(sessionId: string): Promise<void> {
  if (!canUseLiveSupabase()) return;
  try {
    await supabase
      .from('portal_sessions')
      .update({ last_active_at: new Date().toISOString() })
      .eq('id', sessionId);
  } catch {
    // Ignore
  }
}

export async function revokePortalSessionInSupabase(sessionId: string, reason: string): Promise<void> {
  if (!canUseLiveSupabase()) return;
  const { error } = await supabase
      .from('portal_sessions')
      .update({
        revoked_at: new Date().toISOString(),
        revocation_reason: reason,
      })
      .eq('id', sessionId);
  assertSuccess(error);
}

export async function revokeReservationSessionsInSupabase(reservationRef: string, reason: string): Promise<void> {
  if (!canUseLiveSupabase()) return;
  const { error } = await supabase
      .from('portal_sessions')
      .update({
        revoked_at: new Date().toISOString(),
        revocation_reason: reason,
      })
      .eq('reservation_ref', reservationRef)
      .is('revoked_at', null);
  assertSuccess(error);
}
