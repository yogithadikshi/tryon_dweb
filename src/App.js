import React, { useEffect, useMemo, useRef, useState } from 'react';
import Header from './components/Header';
import LiveStudioMirror from './components/LiveStudioMirror';
import TryOnStudio from './components/TryOnStudio';
import CollectionModal from './components/CollectionModal';
import {
  JEWELLERY_COLLECTION,
  filterJewelleryPieces,
} from './data/jewellery';

export default function App() {
  const [activePage, setActivePage] = useState('live-studio');
  const [selectedAudience, setSelectedAudience] = useState('womens');
  const [selectedSubcategory, setSelectedSubcategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPiece, setSelectedPiece] = useState(
    () => JEWELLERY_COLLECTION.find((item) => item.id === 'w-ring-solitaire') || JEWELLERY_COLLECTION[0]
  );
  const [mirrorModalMode, setMirrorModalMode] = useState(null); // null | 'camera' | 'capture' | 'upload'
  const [uploadedImage, setUploadedImage] = useState(null);
  const [collectionOpen, setCollectionOpen] = useState(false);
  const fileInputRef = useRef(null);

  const filteredPieces = useMemo(
    () =>
      filterJewelleryPieces(JEWELLERY_COLLECTION, {
        audience: selectedAudience,
        category: selectedSubcategory,
        search: searchQuery,
      }),
    [selectedAudience, selectedSubcategory, searchQuery]
  );

  useEffect(() => {
    if (
      filteredPieces.length > 0 &&
      !filteredPieces.some((item) => item.id === selectedPiece?.id)
    ) {
      setSelectedPiece(filteredPieces[0]);
    }
  }, [filteredPieces, selectedPiece]);

  const handleSelectAudience = (audienceId) => {
    setSelectedAudience(audienceId);
    setSelectedSubcategory('All');
  };

  const handleSearchChange = (value) => {
    setSearchQuery(value);
    if (value.trim().length > 0 && activePage === 'live-studio' && !collectionOpen && !mirrorModalMode) {
      setActivePage('try-on');
    }
  };

  const handleResetFilters = () => {
    setSelectedSubcategory('All');
    setSearchQuery('');
  };

  const handleSelectPiece = (piece) => {
    setSelectedPiece(piece);
    if (piece?.audience) {
      setSelectedAudience(piece.audience);
    }
  };

  useEffect(() => {
    return () => {
      if (uploadedImage) {
        URL.revokeObjectURL(uploadedImage);
      }
    };
  }, [uploadedImage]);

  const handleOpenMirror = (mode) => {
    if (mode !== 'upload' && uploadedImage) {
      URL.revokeObjectURL(uploadedImage);
      setUploadedImage(null);
    }
    setMirrorModalMode(mode);
  };

  const handleUploadClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (uploadedImage) {
      URL.revokeObjectURL(uploadedImage);
    }
    const nextUrl = URL.createObjectURL(file);
    setUploadedImage(nextUrl);
    if (activePage === 'live-studio') {
      setMirrorModalMode('upload');
    }
  };

  const handleHeaderTabSelect = (tabId) => {
    if (tabId === 'live-studio') {
      setActivePage('live-studio');
      return;
    }
    handleSelectAudience(tabId);
    setActivePage('try-on');
  };

  const activeHeaderTab = activePage === 'live-studio' ? 'live-studio' : selectedAudience;

  return (
    <div className="min-h-screen bg-[#F6F2EA] text-[#091933]">
      <Header
        activeTab={activeHeaderTab}
        onSelectTab={handleHeaderTabSelect}
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        onTryOnClick={() => handleOpenMirror('camera')}
      />

      <main>
        {activePage === 'live-studio' ? (
          <LiveStudioMirror
            onOpenCamera={() => handleOpenMirror('camera')}
            onCapturePhoto={() => handleOpenMirror('capture')}
            onUploadClick={handleUploadClick}
            onBrowseCollection={() => setCollectionOpen(true)}
          />
        ) : (
          <TryOnStudio
            mode="try-on"
            isFullScreen={false}
            selectedAudience={selectedAudience}
            selectedSubcategory={selectedSubcategory}
            searchQuery={searchQuery}
            onSelectAudience={handleSelectAudience}
            onSelectSubcategory={setSelectedSubcategory}
            onResetFilters={handleResetFilters}
            selectedPiece={selectedPiece}
            onSelectPiece={handleSelectPiece}
            uploadedImage={uploadedImage}
            onRequestUpload={handleUploadClick}
          />
        )}
      </main>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Upload portrait photo"
      />

      {mirrorModalMode && (
        <TryOnStudio
          mode={mirrorModalMode}
          isFullScreen
          selectedAudience={selectedAudience}
          selectedSubcategory={selectedSubcategory}
          searchQuery={searchQuery}
          onSelectAudience={handleSelectAudience}
          onSelectSubcategory={setSelectedSubcategory}
          onResetFilters={handleResetFilters}
          selectedPiece={selectedPiece}
          onSelectPiece={handleSelectPiece}
          uploadedImage={uploadedImage}
          onRequestUpload={handleUploadClick}
          onClose={() => setMirrorModalMode(null)}
        />
      )}

      <CollectionModal
        isOpen={collectionOpen}
        selectedAudience={selectedAudience}
        selectedSubcategory={selectedSubcategory}
        searchQuery={searchQuery}
        onSelectAudience={handleSelectAudience}
        onSelectSubcategory={setSelectedSubcategory}
        onResetFilters={handleResetFilters}
        selectedPiece={selectedPiece}
        onSelectPiece={handleSelectPiece}
        onClose={() => setCollectionOpen(false)}
        onTryNow={() => {
          setCollectionOpen(false);
          setActivePage('try-on');
        }}
      />
    </div>
  );
}
