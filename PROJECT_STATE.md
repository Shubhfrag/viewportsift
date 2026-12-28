# DiffScope 0.1.0 release candidate

Private, unpublished. Draft PR #1 targets Phase 3. No launch or merge approved. Earlier engineering records remain in Git history at 01bf42611f12e3ccdaf50026726a46cf0783b705.

[Validation](https://github.com/Shubhfrag/diffscope/actions/runs/52387286995) at d47469af900b30e8aa2e067ca33789823e804d4c passed 40 tests each on Ubuntu 24.04 / Node 24.22.3 and Windows Server 2022 and macOS 15 / Node 22.23.5. No test skips. The Linux candidate has 29 files, 38,921 bytes, SHA-256 09491d6b269e12178c68c2a606941c7ebcfeafa0379d9e4bdea14a078dddcb28. npm audit reported zero known production vulnerabilities.

On the Ubuntu runner, the synthetic 1,673-element desktop comparison took 5.13 s including report generation. Replay took 1.44 s and peaked at 162 MiB CLI RSS. These are single observations, not worst-case memory limits. Reproduce with node test/release.mjs after build and browser installation in a clean checkout.

Physical Windows Edge review passed. Locked local installation remains unverified due to unavailable supported Node runtime and denied npm network access. Before launch, resolve the existing diffscope executable name collision, check registry permissions, review history and enable private reporting. Repeat validation on the exact publication commit. See README for usage.
