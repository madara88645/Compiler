from datetime import datetime, timezone
from typing import Optional, Dict, Any
from pydantic import BaseModel, Field


class HistoryEntry(BaseModel):
    id: str = Field(..., max_length=100)
    # Existing SQLite rows use naive UTC timestamps. Keep that ordering and wire format.
    timestamp: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc).replace(tzinfo=None)
    )
    prompt_text: str = Field(..., max_length=30000)
    source: str = Field(default="user", max_length=50)  # user, optimizer, system, import
    parent_id: Optional[str] = Field(default=None, max_length=100)
    metadata: Dict[str, Any] = Field(default_factory=dict)
    score: Optional[float] = None

    def to_dict(self) -> Dict[str, Any]:
        """Return a JSON-serializable representation for CLI consumers."""
        return self.model_dump(mode="json")
