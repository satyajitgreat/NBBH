-- Global stop for server-side posting. One row fences concurrent API and worker writes.
create table service_gate(
 singleton boolean primary key default true check(singleton),
 mode text not null check(mode in ('OPEN','HOLD','PICKUP_ONLY')),
 revision int not null check(revision>0),
 proposed text check(proposed in ('OPEN','PICKUP_ONLY')),
 proposer text references users(uid),
 check((proposed is null)=(proposer is null)),
 check(proposed is null or proposed<>mode)
);
insert into service_gate(mode,revision) values('OPEN',1);
create table service_gate_log(
 revision int primary key,actor text not null references users(uid),
 action text not null check(action in ('STOP','REQUEST_OPEN','REQUEST_PICKUP','ACCEPT','DECLINE')),
 mode text not null,prior_mode text not null,reason text not null,evidence text unique not null,
 devices jsonb not null,reconciled boolean not null,devices_checked boolean not null,
 check(action<>'ACCEPT' or (reconciled and (devices_checked or jsonb_array_length(devices)=0))),
 recorded timestamptz not null default clock_timestamp()
);
create trigger retain_service_gate_log before update or delete on service_gate_log for each row execute function immutable_record();
