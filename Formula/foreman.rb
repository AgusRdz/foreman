# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.40"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.40/foreman-darwin-arm64.tar.gz"
      sha256 "744ccd4e9a9734b44a512e5cb3405c1c6e8761bf5fcb5bef45575ec3d4a5c29c"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.40/foreman-darwin-x64.tar.gz"
      sha256 "acf61df548de48fcff82d8b093028944cfc6288931e09cddb905cc5497340c35"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.40/foreman-linux-arm64.tar.gz"
      sha256 "013596fc39b31a91bdf36fab8f539fad0df2e31241a23e8c219896f2a6409b36"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.40/foreman-linux-x64.tar.gz"
      sha256 "4dd248e9e83deaa844f2c9673fc288736e55363db5a46c76ba5b1fd35c161246"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"foreman"
  end

  def caveats
    <<~EOS
      To finish, add foreman's hooks to Claude Code and start it at every logon:
        foreman install-hooks
        foreman install-autostart
      Then open http://127.0.0.1:7430. Homebrew updates it: brew upgrade agusrdz/foreman/foreman
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/foreman version")
  end
end
