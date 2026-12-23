# Object store evaluation: replace SeaweedFS?

Decision record for [#679](https://github.com/tonyarcher/webapp-workbench/issues/679).
Status: **keep SeaweedFS short term**; run a bounded spike before any swap.

## Why

SeaweedFS is the dependency that keeps costing deploy time:

- It has wedged in uninterruptible `D` state under I/O load, with master/filer
  gRPC keepalives failing, until Docker Desktop was restarted.
- Its compose healthcheck is TCP-only (`nc -z 127.0.0.1 8333`). It can pass
  while the S3 API behind the open socket is hung or failing, which is exactly
  when the container looked healthy but requests stuck.
- Host-port bookkeeping is error-prone: the store port, the SSH tunnel port,
  and `S3_ENDPOINT` must agree (now partly mitigated: the tunnel uses 19000 and
  remote deploys rewrite a loopback endpoint).
- A hung publish used to hang the deploy forever (now bounded at 300 s with the
  command in the error).

None of that is a proven property of SeaweedFS itself; it may be resource
pressure. But the store is also the one component whose data we could rebuild
from the git tree (static assets) plus a copy of offloaded bodies.

## What the store must do

1. S3 API for the host publish: `mc mb`, `mc mirror --overwrite --remove`,
   `mc cp`, and `aws s3 sync --delete` when the AWS CLI path is used.
2. **Anonymous read** for the gateway asset proxy: nginx proxies the assets
   location with a plain `proxy_pass` and no signature, so the bucket must
   allow unauthenticated GET/HEAD (the current SeaweedFS identity has an
   anonymous read identity for exactly this).
3. Authenticated read/write for Times Up body offload and schema docs.
4. A container that runs in compose, listens inside the network, and can be
   published loopback-only on one host port.
5. A healthcheck that proves S3 readiness, not just an open socket.
6. Small memory/disk footprint, a pinnable image tag, and a backup/restore path.

## Candidates

| Store                       | Shape (reported)                                        | S3 coverage            | Anonymous read           | Footprint            | Maturity                             |
| --------------------------- | ------------------------------------------------------- | ---------------------- | ------------------------ | -------------------- | ------------------------------------ |
| SeaweedFS (incumbent, 4.58) | Go; master + volume + filer + S3 gateway in one process | Verified for our calls | Yes, configured identity | Measured ~250 MB RSS | Active, with the incidents above     |
| Garage                      | Rust; single binary, multi-node by design               | Unverified             | Unverified               | Unverified           | Active project; unverified here      |
| RustFS                      | Rust; MinIO-compatible single binary                    | Unverified             | Unverified               | Unverified           | New line; unverified here            |
| Versity S3 Gateway          | Go; S3 front end over a POSIX directory                 | Unverified             | Unverified               | Unverified           | Active project; unverified here      |
| S3Proxy                     | Java; S3 over filesystem or other backends              | Unverified             | Unverified               | JVM; unverified      | Mature project; unverified here      |
| MinIO                       | Go                                                      | Broad                  | Policy-based             | Small                | Excluded: images no longer pull here |

Except for the incumbent row, every cell is a claim from each project's own
documentation, not a measurement from this repo. The spike turns claims into
facts; do not record a candidate as compatible until the hard calls below pass.

## Hard acceptance test for the spike

In a throwaway compose project, with no prod change:

1. `mc mb` + `mc mirror --overwrite --remove` an app dist tree, then `mc ls` it.
2. `aws s3 sync --delete` the same tree when the AWS CLI is installed.
3. Anonymous `GET` of one asset through the store's HTTP port (the gateway
   does this with no credentials).
4. Authenticated `PUT`/`GET` of a private object (body offload shape).
5. Kill the store mid-upload; the client must fail, and the deploy's 300 s cap
   must end the command with a useful message.
6. Healthcheck: an HTTP readiness probe that fails while the S3 port is down.

## Recommendation

Keep SeaweedFS now. It works, its data is small, and a swap touches the publish
step, body offload, schema docs, and backups at once. The failures so far are as
consistent with host resource pressure (Docker VM, disk) as with SeaweedFS.

Run the spike above against **Garage** and **Versity S3 Gateway** first: both
are small, active, and conceptually simpler than a master+filer+volume stack.
Swap only if a candidate passes all six checks and stays stable under the
publish load that wedged the current store. Otherwise keep SeaweedFS and treat
the wedges as a resource problem.

## Migration path if a candidate wins

- Static assets: republish the whole tree (`--remove` mirror), so no object is
  copied.
- Offloaded bodies and excerpts: `mc mirror` the private prefix from the old
  store to the new one, then switch the endpoint; keep the old volume read-only
  until the new store serves a verified sample.
- Schema docs: regenerate and republish.
- Keep the old store volume for one release as rollback. Backups change shape:
  the current SeaweedFS backup task does not apply to a bucket-only store.

## Follow-ups

- Spike issue: run the six checks for Garage and Versity S3 Gateway.
- Independent of the store: make the compose healthcheck an HTTP readiness
  check with credentials instead of `nc -z`.
