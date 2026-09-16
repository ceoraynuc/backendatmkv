import multer from 'multer';
import path from 'path';

const storage = multer.memoryStorage();

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024, 
  },
  fileFilter: (req, file, cb) => {
    const allowedExtensions = /jpeg|jpg|png|pdf/;
    const extname = allowedExtensions.test(path.extname(file.originalname).toLowerCase());
    
    const isImageOrPdf = 
      file.mimetype.startsWith('image/') || 
      file.mimetype === 'application/pdf' || 
      extname;

    if (isImageOrPdf) {
      return cb(null, true);
    } else {
      cb(new Error('Only images and PDF files are allowed!') as code, false);
    }
  },
});

export default upload;