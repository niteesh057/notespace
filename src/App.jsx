
import { useEffect, useMemo, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";

import Auth from "./Auth";
import { supabase } from "./lib/supabase";

import {
  NotebookPen,
  Plus,
  Search,
  Star,
  Archive,
  Trash2,
  FileText,
  Bold,
  Italic,
  Underline as UnderlineIcon,
  List,
  ListOrdered,
  Heading1,
  Heading2,
  Quote,
  PanelLeftClose,
  Clock,
  Check,
  X,
} from "lucide-react";

import "./App.css";

const welcomeContent = `
  <h2>Your personal space for ideas.</h2>
  <p>Welcome! This is your personal notes workspace.</p>
  <p>You can write anything here and organize your thoughts.</p>
  <h2>Things you can try</h2>
  <ul>
    <li><strong>Bold text</strong> and headings</li>
    <li>Bullet and numbered lists</li>
    <li>Mark important notes as favorites</li>
    <li>Archive notes you don't currently need</li>
  </ul>
  <blockquote>
    <p>Your ideas deserve a place to live.</p>
  </blockquote>
`;

function App() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [notes, setNotes] = useState([]);
  const [notesReady, setNotesReady] = useState(false);
  const [loadingNotes, setLoadingNotes] = useState(true);

  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [view, setView] = useState("all");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [saveStatus, setSaveStatus] = useState("Saved");
  const [appError, setAppError] = useState("");

  // --------------------------------------------------
  // AUTHENTICATION
  // --------------------------------------------------

  useEffect(() => {
    let mounted = true;

    async function getInitialSession() {
      const { data, error } = await supabase.auth.getSession();

      if (!mounted) return;

      if (error) {
        setAppError(error.message);
      }

      setSession(data?.session || null);
      setAuthLoading(false);
    }

    getInitialSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      setAuthLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // --------------------------------------------------
  // LOAD NOTES FROM SUPABASE
  // --------------------------------------------------

  useEffect(() => {
    let cancelled = false;

    async function loadNotes() {
      if (!session?.user?.id) {
        setNotes([]);
        setSelectedId("");
        setNotesReady(true);
        setLoadingNotes(false);
        return;
      }

      setLoadingNotes(true);
      setNotesReady(false);
      setAppError("");

      const { data, error } = await supabase
        .from("notes")
        .select("*")
        .order("updated_at", { ascending: false });

      if (cancelled) return;

      if (error) {
        setAppError(error.message);
        setLoadingNotes(false);
        setNotesReady(false);
        return;
      }

      let loadedNotes = (data || []).map((row) => ({
        id: row.id,
        title: row.title,
        content: row.content || "<p></p>",
        favorite: row.is_favorite,
        archived: row.is_archived,
        updatedAt: new Date(row.updated_at).getTime(),
      }));

      // Create a welcome note for a new account.
      if (loadedNotes.length === 0) {
        const welcomeNote = {
          user_id: session.user.id,
          title: "Welcome to NoteSpace",
          content: welcomeContent,
          is_favorite: true,
          is_archived: false,
        };

        const { data: insertedNote, error: insertError } =
          await supabase
            .from("notes")
            .insert(welcomeNote)
            .select()
            .single();

        if (cancelled) return;

        if (insertError) {
          setAppError(insertError.message);
          setLoadingNotes(false);
          return;
        }

        loadedNotes = [
          {
            id: insertedNote.id,
            title: insertedNote.title,
            content: insertedNote.content,
            favorite: insertedNote.is_favorite,
            archived: insertedNote.is_archived,
            updatedAt: new Date(insertedNote.updated_at).getTime(),
          },
        ];
      }

      setNotes(loadedNotes);

      const firstActiveNote = loadedNotes.find(
        (note) => !note.archived
      );

      setSelectedId(firstActiveNote?.id || "");

      setNotesReady(true);
      setLoadingNotes(false);
    }

    loadNotes();

    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  // --------------------------------------------------
  // SELECTED NOTE
  // --------------------------------------------------

  const selectedNote = notes.find(
    (note) => note.id === selectedId
  );

  // --------------------------------------------------
  // TIPTAP EDITOR
  // --------------------------------------------------

  const editor = useEditor({
    extensions: [
      StarterKit,
      Image.configure({
        inline: false,
        allowBase64: true,
      }),
    ],

    content: selectedNote?.content || "<p></p>",

    editorProps: {
      attributes: {
        class: "note-editor",
        spellcheck: "true",
      },
    },

    onUpdate: ({ editor }) => {
      const html = editor.getHTML();
      const updatedAt = Date.now();

      setSaveStatus("Saving...");

      setNotes((previous) =>
        previous.map((note) =>
          note.id === selectedId
            ? {
              ...note,
              content: html,
              updatedAt,
            }
            : note
        )
      );
    },
  });

  // Update editor when selecting another note.
  useEffect(() => {
    if (editor && selectedNote) {
      if (editor.getHTML() !== selectedNote.content) {
        editor.commands.setContent(
          selectedNote.content || "<p></p>"
        );
      }
    }
  }, [selectedId, editor, selectedNote?.content]);

  // --------------------------------------------------
  // AUTO SAVE NOTES TO SUPABASE
  // --------------------------------------------------

  useEffect(() => {
    if (!notesReady || !session?.user?.id) return;

    if (notes.length === 0) {
      setSaveStatus("Saved");
      return;
    }

    setSaveStatus("Saving...");

    const timeout = setTimeout(async () => {
      const rows = notes.map((note) => ({
        id: note.id,
        user_id: session.user.id,
        title: note.title,
        content: note.content,
        is_favorite: note.favorite,
        is_archived: note.archived,
        updated_at: new Date(note.updatedAt).toISOString(),
      }));

      const { error } = await supabase
        .from("notes")
        .upsert(rows, { onConflict: "id" });

      if (error) {
        console.error("Save error:", error);
        setSaveStatus("Save failed");
        setAppError(error.message);
      } else {
        setSaveStatus("Saved");
        setAppError("");
      }
    }, 700);

    return () => clearTimeout(timeout);
  }, [notes, notesReady, session?.user?.id]);

  // --------------------------------------------------
  // SEARCH AND FILTER
  // --------------------------------------------------

  const filteredNotes = useMemo(() => {
    return notes
      .filter((note) => {
        if (view === "favorites") {
          return note.favorite && !note.archived;
        }

        if (view === "archive") {
          return note.archived;
        }

        return !note.archived;
      })
      .filter((note) => {
        const plain = note.content.replace(/<[^>]*>/g, " ");

        return (note.title + " " + plain)
          .toLowerCase()
          .includes(search.toLowerCase());
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [notes, view, search]);

  // --------------------------------------------------
  // CREATE NOTE
  // --------------------------------------------------

  function createNote() {
    const note = {
      id: crypto.randomUUID(),
      title: "Untitled",
      content: "<p></p>",
      favorite: false,
      archived: false,
      updatedAt: Date.now(),
    };

    setNotes((previous) => [note, ...previous]);
    setSelectedId(note.id);
    setView("all");
    setSearch("");
  }

  // --------------------------------------------------
  // DELETE NOTE
  // --------------------------------------------------

  async function deleteNote(id) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this note?"
    );

    if (!confirmed) return;

    const { error } = await supabase
      .from("notes")
      .delete()
      .eq("id", id);

    if (error) {
      alert("Unable to delete note: " + error.message);
      return;
    }

    const remaining = notes.filter(
      (note) => note.id !== id
    );

    setNotes(remaining);

    if (selectedId === id) {
      const nextNote = remaining.find(
        (note) => !note.archived
      );

      setSelectedId(nextNote?.id || "");
    }
  }

  // --------------------------------------------------
  // FAVORITE
  // --------------------------------------------------

  function toggleFavorite() {
    setNotes((previous) =>
      previous.map((note) =>
        note.id === selectedId
          ? {
            ...note,
            favorite: !note.favorite,
            updatedAt: Date.now(),
          }
          : note
      )
    );
  }

  // --------------------------------------------------
  // ARCHIVE
  // --------------------------------------------------

  function archiveNote() {
    setNotes((previous) =>
      previous.map((note) =>
        note.id === selectedId
          ? {
            ...note,
            archived: !note.archived,
            updatedAt: Date.now(),
          }
          : note
      )
    );

    setSelectedId("");
  }

  // --------------------------------------------------
  // HELPERS
  // --------------------------------------------------

  function formatDate(timestamp) {
    return new Date(timestamp).toLocaleDateString(
      "en-US",
      {
        month: "short",
        day: "numeric",
      }
    );
  }

  function getPreview(content) {
    return (
      content
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim() || "Start writing..."
    );
  }

  const activeCount = notes.filter(
    (note) => !note.archived
  ).length;

  // --------------------------------------------------
  // LOADING AND LOGIN
  // --------------------------------------------------

  if (authLoading) {
    return (
      <div className="auth-container">
        <div className="auth-card">
          <h2>Loading NoteSpace...</h2>
        </div>
      </div>
    );
  }

  if (!session) {
    return <Auth />;
  }

  if (loadingNotes) {
    return (
      <div className="auth-container">
        <div className="auth-card">
          <h2>Loading your notes...</h2>
        </div>
      </div>
    );
  }

  // --------------------------------------------------
  // MAIN UI
  // --------------------------------------------------

  return (
    <div className="app-shell">
      {sidebarOpen && (
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-icon">
              <NotebookPen size={21} />
            </div>

            <span>NoteSpace</span>

            <button
              className="icon-btn collapse-btn"
              onClick={() => setSidebarOpen(false)}
            >
              <PanelLeftClose size={18} />
            </button>
          </div>

          <button
            className="new-note-btn"
            onClick={createNote}
          >
            <Plus size={18} />
            Create new note
            <span>⌘ N</span>
          </button>

          <div className="sidebar-label">
            WORKSPACE
          </div>

          <nav className="navigation">
            <button
              className={
                view === "all"
                  ? "nav-item active"
                  : "nav-item"
              }
              onClick={() => setView("all")}
            >
              <FileText size={18} />
              All Notes
              <span>{activeCount}</span>
            </button>

            <button
              className={
                view === "favorites"
                  ? "nav-item active"
                  : "nav-item"
              }
              onClick={() => setView("favorites")}
            >
              <Star size={18} />
              Favorites
            </button>

            <button
              className={
                view === "archive"
                  ? "nav-item active"
                  : "nav-item"
              }
              onClick={() => setView("archive")}
            >
              <Archive size={18} />
              Archive
            </button>
          </nav>

          <div className="sidebar-bottom">
            <div className="storage-indicator">
              <div className="storage-icon">
                <NotebookPen size={17} />
              </div>

              <div>
                <strong>Your personal space</strong>
                <p>Organize your thoughts.</p>
              </div>
            </div>

            <div className="sidebar-footer">
              NOTESPACE · PERSONAL WORKSPACE
            </div>
          </div>
        </aside>
      )}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            {!sidebarOpen && (
              <button
                className="icon-btn"
                onClick={() => setSidebarOpen(true)}
              >
                <NotebookPen size={20} />
              </button>
            )}

            <div className="breadcrumb">
              Workspace <span>/</span>{" "}
              {view === "all"
                ? "All Notes"
                : view === "favorites"
                  ? "Favorites"
                  : "Archive"}
            </div>
          </div>

          <div className="topbar-right">
            <div className="save-status">
              <Check size={14} />
              {saveStatus}
            </div>

            <div className="avatar">N</div>
          </div>
        </header>

        <div className="workspace">
          {/* NOTES PANEL */}

          <section className="notes-panel">
            <div className="panel-heading">
              <div>
                <h1>
                  {view === "all"
                    ? "All Notes"
                    : view === "favorites"
                      ? "Favorites"
                      : "Archive"}
                </h1>

                <p>Your thoughts, all in one place.</p>
              </div>

              <button
                className="add-mobile"
                onClick={createNote}
              >
                <Plus size={18} />
              </button>
            </div>

            <div className="search-box">
              <Search size={17} />

              <input
                placeholder="Search your notes..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />

              {search && (
                <button onClick={() => setSearch("")}>
                  <X size={15} />
                </button>
              )}
            </div>

            <div className="notes-list">
              {filteredNotes.length === 0 ? (
                <div className="empty-list">
                  <FileText size={28} />

                  <strong>No notes found</strong>

                  <p>Create a note to get started.</p>

                  <button onClick={createNote}>
                    Create note
                  </button>
                </div>
              ) : (
                filteredNotes.map((note) => (
                  <button
                    key={note.id}
                    className={
                      selectedId === note.id
                        ? "note-card selected"
                        : "note-card"
                    }
                    onClick={() => setSelectedId(note.id)}
                  >
                    <div className="note-card-top">
                      <strong>{note.title}</strong>

                      {note.favorite && (
                        <Star
                          size={14}
                          className="favorite-icon"
                          fill="currentColor"
                        />
                      )}
                    </div>

                    <p>{getPreview(note.content)}</p>

                    <span>
                      {formatDate(note.updatedAt)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </section>

          {/* EDITOR PANEL */}

          <section className="editor-panel">
            {selectedNote && !selectedNote.archived ? (
              <>
                <div className="editor-header">
                  <div>
                    <div className="editor-date">
                      <Clock size={13} />
                      Last edited{" "}
                      {formatDate(selectedNote.updatedAt)}
                    </div>
                  </div>

                  <div className="editor-actions">
                    <button
                      className={
                        selectedNote.favorite
                          ? "icon-btn favorited"
                          : "icon-btn"
                      }
                      title="Favorite"
                      onClick={toggleFavorite}
                    >
                      <Star
                        size={18}
                        fill={
                          selectedNote.favorite
                            ? "currentColor"
                            : "none"
                        }
                      />
                    </button>

                    <button
                      className="icon-btn"
                      title="Archive"
                      onClick={archiveNote}
                    >
                      <Archive size={18} />
                    </button>

                    <button
                      className="icon-btn delete-btn"
                      title="Delete"
                      onClick={() => deleteNote(selectedId)}
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>

                {/* TEXT FORMATTING TOOLBAR */}

                <div className="toolbar">
                  <button
                    title="Bold"
                    className={
                      editor?.isActive("bold")
                        ? "tool-active"
                        : ""
                    }
                    onClick={() =>
                      editor
                        ?.chain()
                        .focus()
                        .toggleBold()
                        .run()
                    }
                  >
                    <Bold size={17} />
                  </button>

                  <button
                    title="Italic"
                    className={
                      editor?.isActive("italic")
                        ? "tool-active"
                        : ""
                    }
                    onClick={() =>
                      editor
                        ?.chain()
                        .focus()
                        .toggleItalic()
                        .run()
                    }
                  >
                    <Italic size={17} />
                  </button>

                  <button
                    title="Underline"
                    className={
                      editor?.isActive("underline")
                        ? "tool-active"
                        : ""
                    }
                    onClick={() =>
                      editor
                        ?.chain()
                        .focus()
                        .toggleUnderline()
                        .run()
                    }
                  >
                    <UnderlineIcon size={17} />
                  </button>

                  <span className="tool-divider" />

                  <button
                    title="Heading 1"
                    className={
                      editor?.isActive("heading", {
                        level: 1,
                      })
                        ? "tool-active"
                        : ""
                    }
                    onClick={() =>
                      editor
                        ?.chain()
                        .focus()
                        .toggleHeading({ level: 1 })
                        .run()
                    }
                  >
                    <Heading1 size={18} />
                  </button>

                  <button
                    title="Heading 2"
                    className={
                      editor?.isActive("heading", {
                        level: 2,
                      })
                        ? "tool-active"
                        : ""
                    }
                    onClick={() =>
                      editor
                        ?.chain()
                        .focus()
                        .toggleHeading({ level: 2 })
                        .run()
                    }
                  >
                    <Heading2 size={18} />
                  </button>

                  <span className="tool-divider" />

                  <button
                    title="Bullet list"
                    onClick={() =>
                      editor
                        ?.chain()
                        .focus()
                        .toggleBulletList()
                        .run()
                    }
                  >
                    <List size={18} />
                  </button>

                  <button
                    title="Numbered list"
                    onClick={() =>
                      editor
                        ?.chain()
                        .focus()
                        .toggleOrderedList()
                        .run()
                    }
                  >
                    <ListOrdered size={18} />
                  </button>

                  <button
                    title="Quote"
                    onClick={() =>
                      editor
                        ?.chain()
                        .focus()
                        .toggleBlockquote()
                        .run()
                    }
                  >
                    <Quote size={17} />
                  </button>
                </div>

                {/* EDITOR */}

                <div className="editor-scroll">
                  <div className="editor-content">
                    <input
                      className="note-title-input"
                      type="text"
                      placeholder="Untitled"
                      value={selectedNote?.title || ""}
                      onChange={(e) => {
                        const newTitle = e.target.value;

                        setNotes((previous) =>
                          previous.map((note) =>
                            note.id === selectedId
                              ? {
                                ...note,
                                title: newTitle,
                                updatedAt: Date.now(),
                              }
                              : note
                          )
                        );
                      }}
                    />

                    <EditorContent editor={editor} />
                  </div>

                  <div className="editor-bottom">
                    <span>Made for your thoughts.</span>

                    <span>
                      {saveStatus === "Saved"
                        ? "All changes saved to cloud"
                        : saveStatus === "Saving..."
                          ? "Saving..."
                          : "Unable to save changes"}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <div className="editor-empty">
                <div className="empty-icon">
                  <NotebookPen size={32} />
                </div>

                <h2>Your space, your thoughts.</h2>

                <p>
                  Select a note or create a new one to
                  start writing.
                </p>

                <button
                  className="new-note-btn"
                  onClick={createNote}
                >
                  <Plus size={18} />
                  Create a note
                </button>
              </div>
            )}
          </section>
        </div>

        {appError && (
          <div className="app-error">
            {appError}
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
