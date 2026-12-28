# DiffScope 0.1.0 · publication gate

Private release review against Phase 3. Do not merge or publish without approval.

[Release validation](https://github.com/Shubhfrag/diffscope/actions/runs/52392089320) at ca28e9b44e2135d6ebb3ce6aac265a78d79c2722 passed 40 tests each on Windows Server 2022 and macOS 15 (22.23.5) and Ubuntu 24.04 (24.22.3). Windows tarball 39,006 bytes, SHA-256 6eef38c03ccc629d2348c22ee85dd64af73898f36966e8570b2effdd8033cd8c. Replaces the previous 09491d6b candidate.

[Direct Windows Node 26.15.1](https://github.com/Shubhfrag/diffscope/actions/runs/52389455477) passed install, typecheck, build and 19 unit tests but timed out after Chromium download. Support unchanged. Additional hosted verification bootstrapped temporary Node 24.22.3 from Node 26, installed the package, checked two fixture URLs and the standalone report, replayed saved evidence without Chromium and cleaned up. Physical Windows verification still requires running node verify.cjs outside the network-restricted agent.

Before publication: approve identity (ViewportSift recommended, unchanged pending approval), verify npm rights, review logs and attribution, enable private reporting, validate the final publication tree and review a main-targeted PR. This PR targets Phase 3.
