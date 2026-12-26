package models

// Idea is what the typed completion test completes.
type Idea struct {
	ID    int64
	Title string
}

// Summary is a method the completion lists.
func (i *Idea) Summary() string { return i.Title }
