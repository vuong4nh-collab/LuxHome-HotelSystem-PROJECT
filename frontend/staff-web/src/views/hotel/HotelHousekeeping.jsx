import React, { useCallback, useEffect, useState } from 'react';
import api from '../../api';

export default function HotelHousekeeping() {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/housekeeping/tasks');
      if (!Array.isArray(data?.data)) throw new Error('Dữ liệu buồng phòng không hợp lệ.');
      setTasks(data.data);
    } catch (loadError) {
      setError(loadError.response?.data?.message || loadError.message || 'Không thể tải nhiệm vụ buồng phòng.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const updateTaskStatus = async (taskId, status) => {
    setSavingId(taskId);
    setError('');
    try {
      const { data } = await api.patch(`/housekeeping/tasks/${taskId}/status`, { status });
      if (!data?.data) throw new Error('Máy chủ không trả về nhiệm vụ đã cập nhật.');
      setTasks((current) => current.map((task) => task.id === taskId
        ? { ...task, ...data.data, room: task.room, assignee: task.assignee }
        : task));
    } catch (updateError) {
      setError(updateError.response?.data?.message || updateError.message || 'Không thể cập nhật nhiệm vụ.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="tab-housekeeping">
      <div className="page-header flex-between">
        <div>
          <h2>Quản Lý Buồng Phòng &amp; Bảo Trì</h2>
          <p>Phân công công việc dọn dẹp và kiểm tra trạng thái phòng</p>
        </div>
        <button type="button" className="btn btn-sm btn-secondary" onClick={loadTasks} disabled={loading}>
          Làm mới
        </button>
      </div>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}

      <div className="panel">
        <table className="custom-table">
          <thead>
            <tr>
              <th>Số Phòng</th>
              <th>Loại Nhiệm Vụ</th>
              <th>Độ Ưu Tiên</th>
              <th>Nhân Viên Phụ Trách</th>
              <th>Ghi Chú</th>
              <th>Trạng Thái</th>
              <th>Cập Nhật</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="7" role="status">Đang tải nhiệm vụ...</td></tr>
            ) : tasks.length === 0 ? (
              <tr><td colSpan="7">Chưa có nhiệm vụ buồng phòng.</td></tr>
            ) : tasks.map((task) => {
              const statusLabel = task.status === 'Done' ? 'Completed' : task.status;
              return (
                <tr key={task.id}>
                  <td><span className="room-pill">P.{task.room?.room_number || '—'}</span></td>
                  <td>{task.task_type}</td>
                  <td><span className={`priority-badge priority-${String(task.priority || '').toLowerCase()}`}>{task.priority}</span></td>
                  <td>{task.assignee?.full_name || 'Chưa phân công'}</td>
                  <td>{task.notes || '—'}</td>
                  <td><span className={`status-badge ${String(statusLabel || '').toLowerCase()}`}>{statusLabel}</span></td>
                  <td>
                    <select
                      className="form-control-sm"
                      aria-label={`Cập nhật trạng thái nhiệm vụ phòng ${task.room?.room_number || task.id}`}
                      value={task.status}
                      disabled={savingId === task.id}
                      onChange={(event) => updateTaskStatus(task.id, event.target.value)}
                    >
                      <option value="Pending">Pending (Chờ)</option>
                      <option value="InProgress">InProgress (Đang dọn)</option>
                      <option value="Done">Completed (Hoàn tất)</option>
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
