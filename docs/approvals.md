# Human Approvals

`@1122/approvals` is the provider-independent human approval boundary for sensitive worker actions. It persists requests and decisions in PostgreSQL, coordinates task waiting/resume state, publishes typed events, and supplies the one-time tool execution gate.

Approval is required by default for external publishing, external email, file deletion, production modification, spending, and meeting invitations. Platform composition may add stricter policy, but must not turn approval into a permission grant: the ordinary deny-by-default permission check always runs first.

Requests contain an operator-safe action summary, not credentials or provider tokens. The database enforces exact worker/task/run references, one unresolved request per run, terminal decision state, and bounded expiry. Operator identity comes from the authenticated caller and must never be accepted from an untrusted worker prompt.

Approved requests are single-use capabilities. `PostgresToolApprovalGate` compares the request to the invocation context and tool name, verifies running task state and expiry, and atomically sets its consumption timestamp. Provider invocation occurs only after that transaction succeeds.

Rejected or expired work resumes so the agent can report the denial, revise its proposal, or finish through an allowed path. An operator API and UI will compose this service in their respective features; direct repository exposure is not an operator authentication mechanism.
