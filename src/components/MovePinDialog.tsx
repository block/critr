import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { type BoardSummary, errorMessage } from '../model.ts';

interface MovePinDialogProps {
  boards: BoardSummary[];
  onMove: (destination: string, operationId: string) => Promise<void>;
  onClose: () => void;
}

export default function MovePinDialog({ boards, onMove, onClose }: MovePinDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const attemptRef = useRef<string | null>(null);
  const [destination, setDestination] = useState('');
  const [error, setError] = useState('');
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const handleClose = () => {
    if (moving) return;
    dialogRef.current?.close();
    onClose();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (moving || !destination) return;
    attemptRef.current ||= crypto.randomUUID();
    setMoving(true);
    setError('');
    try {
      await onMove(destination, attemptRef.current);
    } catch (err) {
      setError(`Could not move pin: ${errorMessage(err)}`);
      setMoving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="modal-backdrop"
      aria-labelledby="move-pin-title"
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
    >
      <form className="modal-card max-w-[420px]" onSubmit={handleSubmit}>
        <h2 className="m-0" id="move-pin-title">
          Move pin to another board
        </h2>
        <label htmlFor="move-pin-destination">Destination board</label>
        <select
          id="move-pin-destination"
          className="field-input"
          value={destination}
          disabled={moving || Boolean(attemptRef.current)}
          onChange={(event) => setDestination(event.target.value)}
        >
          <option value="">Select a board</option>
          {boards.map((board) => (
            <option key={board.id} value={board.id}>
              {board.title}
            </option>
          ))}
        </select>
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-1.5">
          <button type="button" className="btn" disabled={moving} onClick={handleClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={moving || !destination}>
            {moving ? 'Moving…' : error ? 'Retry move' : 'Move pin'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
