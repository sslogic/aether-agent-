import sys
import json

def main():
    if len(sys.argv) < 3:
        print(json.dumps({"error": "Usage: face_arcface.py <img1> <img2>"}))
        return
    img1_path, img2_path = sys.argv[1], sys.argv[2]
    try:
        import cv2
        import numpy as np
        from insightface.app import FaceAnalysis
    except ImportError as e:
        print(json.dumps({
            "available": False,
            "error": f"InsightFace not installed ({e}). Install with: pip install insightface onnxruntime-gpu opencv-python"
        }))
        return

    app = FaceAnalysis(name="buffalo_l")
    app.prepare(ctx_id=0, det_size=(640, 640))

    im1 = cv2.imread(img1_path)
    im2 = cv2.imread(img2_path)
    f1 = app.get(im1) if im1 is not None else []
    f2 = app.get(im2) if im2 is not None else []

    if not f1 or not f2:
        print(json.dumps({"available": True, "error": "Could not detect a face in one or both images."}))
        return

    e1 = f1[0].normed_embedding
    e2 = f2[0].normed_embedding
    sim = float(np.dot(e1, e2))
    print(json.dumps({
        "available": True,
        "engine": "InsightFace Buffalo_L (ArcFace 512-D)",
        "similarityPercent": round(max(0.0, sim) * 100, 2),
        "match": sim >= 0.35
    }))

if __name__ == "__main__":
    main()
