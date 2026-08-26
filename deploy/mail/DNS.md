# NarXploit send-only mail DNS

Keep application mail disabled until every record below resolves publicly.
Use TTL 300 during setup; it can be raised to 3600 after verification.

| Type | Name | Value |
| --- | --- | --- |
| A | `mail.narxploit.narxoz.kz` | `77.240.38.213` |
| TXT | `narxploit.narxoz.kz` | `v=spf1 ip4:77.240.38.213 -all` |
| TXT | `nrx2026._domainkey.narxploit.narxoz.kz` | `v=DKIM1; h=sha256; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAl8Oi8epsNJSJ3H9umhqpZSXROfIyPGEuPpcUCmFCVk5hlLj+cm/S96aCcJE594gYhv7RNg2A+nHK1gtBJOrpkWwk0BIuPtQ9YKElJyrQdG+70vB02jGb0MeoYbJDLVG+kQ0Gv7sOKLryMPzJlhyWM8nndhchd3mY65fgZ/zuog5OLVFkN7/QIn5dp7i54J6Mb39udQ0NSAR2S4ri7Wf1OJ0aGQ7nEw5w+/jHZIk8W2U4JPatR4Ir11xeClFk0+G0zUTIwn9EW3vclMuO7rCx3B7kI92TxGzmIOxt0bHUqE5ZXV4Mdbcl+5GLa2uQSymK5LwnNNxMZnx84iDhpM0GPwIDAQAB` |
| TXT | `_dmarc.narxploit.narxoz.kz` | `v=DMARC1; p=quarantine; adkim=s; aspf=s` |

PS Cloud must configure reverse DNS (PTR) separately:

```text
77.240.38.213 -> mail.narxploit.narxoz.kz
```

Do not change the existing MX records for `narxoz.kz`; university mail remains
hosted by Google. This VPS listens for SMTP on loopback only and sends mail but
does not host user inboxes.

The VPS must send mail over IPv4 because reverse DNS is configured for
`77.240.38.213`, not for its IPv6 address:

```text
postconf -e "inet_protocols = ipv4"
systemctl restart postfix
```
