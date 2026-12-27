# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.38"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.38/foreman-darwin-arm64.tar.gz"
      sha256 "6e9569327b9e4191314f120d740b36b9305461b22d72113a5246038b6b8f6e5e"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.38/foreman-darwin-x64.tar.gz"
      sha256 "7e4d3d4a03424730e43f9349471f5f7f2441d6491ae6ceb88019b2ee6836ea8f"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.38/foreman-linux-arm64.tar.gz"
      sha256 "581710107df10e9897a5ed484d6b07ed51f92529b7e63e988bfee79d482c3c0c"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.38/foreman-linux-x64.tar.gz"
      sha256 "65654e5edc05a00fde12ab06c97562c9d95c7c522f91c9f98cb5e2cd520b07ea"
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
