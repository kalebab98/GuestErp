import React from 'react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {groupStaffInbox} from '@/features/messaging/staffInbox';
import {stayMessagingService, type StayThread, type StayMessage} from '@/features/messaging/stayMessagingService';
import {StaffMessagesPage} from '@/features/staff/pages/StaffMessagesPage';

const thread=(id:string,unit:string,opts:Partial<StayThread>={}):StayThread=>({
  reservation_ref:'qr-device:'+id, apartment_ref:unit+' - QA',guest_name:'QR Guest',
  active:true,last_message:'Hello '+id,last_at:'2026-12-29T12:00:00Z',unread_count:1,...opts
});
const a=thread('a','1A'), b=thread('b','1A',{last_message:'Second phone',last_at:'2026-12-29T12:05:00Z',unread_count:2});
const empty=thread('empty','1A',{last_message:undefined,last_at:undefined,unread_count:0});
const emptyOnly=thread('empty2','2A',{last_message:undefined,last_at:undefined,unread_count:0});
const past=thread('past','1A',{active:false,unread_count:0,last_message:'Old stay'});
const other=thread('c','3A',{unread_count:0});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

describe('staff apartment inbox',()=>{
  it('filters empty QR devices and groups real conversations by permanent apartment unit',()=>{
    const groups=groupStaffInbox([a,b,past,other,empty,emptyOnly]);
    expect(groups.map(g=>g.unit)).toEqual(['1A','3A']);
    expect(groups[0].threads.map(t=>t.reservation_ref)).toEqual([b.reservation_ref,a.reservation_ref,past.reservation_ref]);
    expect(groups[0].unreadCount).toBe(3);
    expect(groups[0].latest.reservation_ref).toEqual(b.reservation_ref);
    expect(groupStaffInbox([empty,emptyOnly])).toEqual([]);
    expect(groupStaffInbox([a,b,other], 'second phone')[0].threads).toHaveLength(2);
  });
  it('opens a single apartment row and routes replies to the explicitly selected private conversation', async()=>{
    const rows=[a,b,empty,emptyOnly,past,other];
    vi.spyOn(stayMessagingService,'staffThreads').mockResolvedValue(rows);
    const fetch=vi.spyOn(stayMessagingService,'staffMessages').mockImplementation(async ref=>[{
      id:'message-'+ref, reservation_ref:ref,apartment_ref:'1A - QA',guest_name:'QR Guest',author_type:'guest',author_name:'Guest',content:ref===a.reservation_ref?'Private A':'Private B',created_at:'2026-12-29T12:00:00Z',staff_read_at:'2026-12-29T12:01:00Z'
    }]);
    vi.spyOn(stayMessagingService,'markRead').mockResolvedValue(undefined);
    const send=vi.spyOn(stayMessagingService,'sendStaff').mockImplementation(async(t,content)=>({
      id:'reply',reservation_ref:t.reservation_ref,apartment_ref:t.apartment_ref,guest_name:t.guest_name,author_type:'staff',author_name:'Front Desk',content,created_at:'2026-12-29T12:06:00Z'
    } as StayMessage));
    render(React.createElement(StaffMessagesPage));
    const row=await screen.findByRole('button',{name:/Apartment 1A/});
    expect(screen.getAllByRole('button',{name:/Apartment 1A/})).toHaveLength(1);
    expect(screen.queryByRole('button',{name:/Apartment 2A/})).toBeNull();
    fireEvent.click(row);
    await screen.findByText('Private B');
    expect(fetch).toHaveBeenCalledWith(b.reservation_ref);
    const selector=screen.getByLabelText('Private conversation');
    expect((selector as HTMLSelectElement).options).toHaveLength(3);
    fireEvent.change(selector,{target:{value:a.reservation_ref}});
    await screen.findByText('Private A');
    expect(screen.queryByText('Private B')).toBeNull();
    const input=screen.getByRole('textbox',{name:'Write a message'});
    await waitFor(()=>expect((input as HTMLTextAreaElement).disabled).toBe(false));
    fireEvent.change(input,{target:{value:'Reply to A only'}});
    fireEvent.click(screen.getByRole('button',{name:/^Send$/}));
    await waitFor(()=>expect(send).toHaveBeenCalledWith(a,'Reply to A only'));
  });
});
