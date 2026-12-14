# How NexLock compares

[← Back to README](../README.md)

Apple Passwords, Google Password Manager and Bitwarden are mature, well-tested products used by millions of people. NexLock is a college project and has **not** been professionally audited. So the honest comparison is not "NexLock is safer". It is: **NexLock explores an idea the others don't offer: proof you can check yourself.**

## The key difference: "trust us" vs "check for yourself"

With every mainstream password manager, you **trust** that the company's servers behave correctly. Encryption means they can't *read* your vault, but you mostly have to take their word that they never *deleted*, *swapped* or *rolled back* anything.

NexLock removes that trust. Your browser signs every version of your vault, and that signature is anchored on a public blockchain that nobody controls. **Your own browser does the checking.**

## Side-by-side

| Feature | Apple Passwords | Google Password Manager | Bitwarden | **NexLock** |
|---|---|---|---|---|
| Encrypted on your device | Yes | Yes (on-device encryption is an opt-in setting) | Yes | **Yes** |
| Server can't read your passwords | Yes | Only with on-device encryption turned on | Yes | **Yes** |
| Works on any browser / OS | Mostly Apple devices (plus iCloud for Windows) | Best in Chrome / Android | Yes | **Yes (web app + Chrome extension)** |
| Open source / inspectable | No | No | Yes | **Yes (this repo)** |
| Each encrypted item bound to its slot (AAD), so swaps are detected | Not publicly documented | Not publicly documented | Not part of its published design | **Yes** |
| Client-signed vault fingerprint with rollback detection | No | No | No | **Yes** |
| Hash-chained, tamper-evident activity log | No | No | Event logs exist (paid plans), not hash-chained | **Yes** |
| Public, independent proof on a blockchain | No | No | No | **Yes (Ethereum)** |
| Phishing-aware autofill | Yes | Yes | Yes | **Yes** |
| Team sharing | Shared groups | Family sharing | Yes (organizations) | **Yes (org key exchange)** |
| Emergency access | Legacy contact (iCloud) | Inactive Account Manager | Yes (premium) | **Yes (time-locked)** |
| Professional security audit | Yes | Yes | Yes (published) | **No (student project)** |
| Mobile apps, sync, years of real-world use | Yes | Yes | Yes | **No** |

## In one sentence

> Other password managers say *"trust us, we can't read your data."* NexLock says *"we can't read your data, and here is public proof, which your own browser checks, that we never changed it either."*

## Why the blockchain is used carefully here

Many "blockchain password manager" ideas put the passwords themselves on the chain. That is a bad idea: blockchains are public forever, so encrypted passwords would be exposed to attackers forever too.

NexLock puts **only fingerprints** (hashes) on-chain. A fingerprint reveals nothing about your data, costs very little to store, and is enough to prove the data wasn't changed. The actual encrypted data stays in a normal database (PostgreSQL).

## No home-made cryptography

NexLock uses only well-known, heavily reviewed algorithms (Argon2id, AES-256-GCM, HMAC-SHA-256, RSA-OAEP, SHA-256 Merkle trees). What is original is **how they are combined** (the integrity protocol), not the algorithms themselves. Inventing your own encryption algorithm is one of the most common and dangerous mistakes in security.
