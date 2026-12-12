class FavoritesManager:
    def __init__(self):
        self.entries = []

    def get_by_id(self, item_id):
        return next((entry for entry in self.entries if entry.id == item_id), None)

    def get_all(self):
        return list(self.entries)


_mgr = None


def get_favorites_manager():
    global _mgr
    if _mgr is None:
        _mgr = FavoritesManager()
    return _mgr
