export function uploadFolder(form, onProgress) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', '/api/projects/upload');
    request.responseType = 'json';
    request.timeout = 600000;
    request.upload.onprogress = ({ loaded, total, lengthComputable }) => {
      if (lengthComputable && total) onProgress(Math.floor(100 * loaded / total));
    };
    request.upload.onload = () => onProgress(100);
    request.onerror = () => reject(new Error('上传连接中断，请检查网络和项目列表后重试'));
    request.ontimeout = () => reject(new Error('上传超时，请刷新项目列表确认是否已接收'));
    request.onload = () => {
      const data = request.response;
      if (request.status >= 200 && request.status < 300 && data?.project?.id) resolve(data);
      else reject(new Error(data?.error || '上传失败，服务响应码 ' + request.status));
    };
    request.send(form);
  });
}
