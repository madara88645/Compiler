"""Create an internal API key for a named owner. Run from the repository root."""

import argparse
import secrets


def create_key(owner: str) -> str | None:
    from api.auth import APIKey, SessionLocal

    with SessionLocal() as db:
        if db.query(APIKey).filter(APIKey.owner == owner).first():
            return None
        key = "sk-" + secrets.token_hex(24)
        db.add(APIKey(key=key, owner=owner, is_active=True))
        db.commit()
        return key


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("owner", help="Internal owner name")
    owner = parser.parse_args().owner.strip()
    if not owner:
        parser.error("Supply a non-empty owner name.")
    key = create_key(owner)
    if key is None:
        print("A key already exists for this owner. No changes made.")
        return
    print("New key. Store it securely. It will not be shown again.")
    print(key)


if __name__ == "__main__":
    main()
